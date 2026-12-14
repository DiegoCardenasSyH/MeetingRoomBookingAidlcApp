# Code Generation Plan — u4-booking (BookingUnit)

## Summary

- Builds: BookingUnit inside `apps/api` — the Booking/config data model, booking repository, BookingService (idempotent create with kernel overlap + same-transaction audit, cancel, list/detail), AvailabilityService (parallel bounded fan-out), ConfigService (60 s TTL cache), the booking/availability/config HTTP routes with app-edge per-user rate limiting, booking metrics + `/health`, migration `006_create_booking_tables`, and their tests (test-after, per the Testing Contract)
- Touches: `repos/meeting-room-booking-app/apps/api/` — new `migrations/006_create_booking_tables.ts`, new `src/domain/{entities,repositories,services}`, new `src/adapters/db/repositories`, `src/adapters/http/{routes,schemas,middleware}`, `src/adapters/observability/bookingMetrics.ts`, booking test files under `tests/`, and small edits to existing shared wiring (`src/app.ts` + `src/adapters/http/routes/index.ts` dependency wiring, `src/adapters/http/routes/health.ts` `/health` endpoint)
- Tests: ~24 vitest tests (Minimal strategy: requirement-driven, one verifiable test per requirement behaviour + happy-path floor per component) — unit tests for domain and API behaviour, integration tests for the migration constraints and repositories against real PostgreSQL (Testcontainers)

## Traceability

Each step maps to its story/requirement. Sources: functional-spec.md (Workflows 1–5), rules.md (BR1.1–BR5.2), entities.md, contract-summary.md (Contracts 1–4, 7), performance-design.md, security-design.md, scalability-design.md, reliability-design.md, observability-design.md, infrastructure-design (inherited platform, Q1–Q4), unit-of-work.md (U4), requirements.md.

## Steps

- [x] **Step 1 — Booking module skeleton (data-model types).** Create `src/domain/entities/Booking.ts` (Booking entity per entities.md: booking_id UUID, room_id, user_id, start_time/end_time UTC minute precision, status `confirmed`|`cancelled`, idempotency_key UUID permanent, optional immutable cancellation_reason ≤500 chars, created_at) and the config entities (`BusinessHoursConfig`, `RateLimitConfig`, `Holiday` — entities.md). Create `src/domain/repositories/BookingRepository.ts` and `src/domain/repositories/ConfigRepository.ts` interfaces (data-access contracts, parameterized-query discipline NFR2.6). Maps to: FR3.1, FR3.3, FR3.8, entities.md. *(test-after: implementation only; tests come with Steps 4/6/8/10)*
- [x] **Step 2 — Verify test runner readiness.** The vitest workspace projects (`unit`, `integration`) in `apps/api/vitest.projects.ts` already cover this unit's test paths (`tests/unit/**`, `tests/integration/**`); verify the exact unit-scoped commands from `unit-test-instructions.md` run green on the current suite before the first new test. Maps to: Testing Contract runner step.
- [x] **Step 3 — Database migration.** Create `migrations/006_create_booking_tables.ts` (custom runner, reversible `down`, registered in `migrations/index.ts`): `bookings` table (booking_id uuid PK default gen_random_uuid(), room_id uuid not null, user_id uuid not null, start_time/end_time timestamptz not null with minute-precision checks, status text not null default 'confirmed' check in ('confirmed','cancelled'), idempotency_key uuid not null, cancellation_reason varchar(500) null, created_at timestamptz not null default now(), check end_time > start_time); the exclusion constraint `EXCLUDE USING gist (room_id WITH =, tstzrange(start_time, end_time) WITH &&) WHERE (status = 'confirmed')` (BR1.3 concurrency backstop, NFR3.2); unique index on `(idempotency_key)` (BR1.5, permanent). Plus `business_hours_config` (singleton row, days/window/timezone), `holidays` (date PK, name ≤200), `rate_limit_config` (singleton, requests_per_minute ≥1, window_seconds ≥1). Maps to: FR3.2, FR3.3, FR3.5, FR3.6, FR3.8, BR1.3, BR1.5, entities.md.
- [x] **Step 4 — Data-model tests (after Step 3).** Integration tests against Testcontainers PostgreSQL: migration creates the tables and constraints; two overlapping confirmed bookings for the same room violate the exclusion constraint; adjacent (end == start) bookings are allowed; a cancelled booking's slot frees (cancelled rows never block); duplicate idempotency_key is rejected; config tables hold their singleton rows and holiday dates. Maps to: BR1.3, BR1.4, BR1.5, BR2.3, FR3.5, FR3.6.
- [x] **Step 5 — Repository layer.** Create `src/adapters/db/repositories/PgBookingRepository.ts` implementing `BookingRepository` (parameterized SQL only, NFR2.6): `findById`, `findByIdempotencyKey`, `insertBooking` (conflict-mapping insert), `cancelBooking`, `listBookings` (owner-scoped or admin-all with optional `user_id` filter, `page`/`pageSize` pagination), `countBookings`. Create `src/adapters/db/repositories/PgConfigRepository.ts` implementing `ConfigRepository` (`getBusinessHoursConfig`, `upsertBusinessHours`, holiday CRUD, `getRateLimitConfig`, `upsertRateLimitConfig`). Both ride the shared pool from `src/adapters/db/pool.ts` (D-1) and accept a transaction executor for the same-transaction audit path. Maps to: NFR2.6, FR3.x persistence, BR5.1 pagination.
- [x] **Step 6 — Repository tests (after Step 5).** Integration tests against Testcontainers PostgreSQL: insert + find round-trip including cancellation_reason immutability (update attempts leave it); idempotency lookup by key; owner-scoped vs admin listing with pagination clamping; config round-trips (business hours upsert, holiday CRUD, rate-limit upsert). Maps to: NFR2.6, BR2.4, BR5.1, SC-u4.2.
- [x] **Step 7 — Business logic.** Create `src/domain/services/BookingService.ts`: `createBooking` (boundary-validated inputs → idempotency check (same payload → 200 original, different payload → 409 per SEC-u4.4/BR1.5) → business-hours validation via `SchedulingKernelV1.validateBusinessHours` with the cached config (BR1.2) → `RoomServiceV1.getBookings` raced against the 2 s budget → `SchedulingKernelV1.checkOverlap` → one DB transaction inserting the booking and calling `AuditServiceV1.logEvent` (Contract 4, same TX, BR4.1; audit failure rolls back) → 409 conflict path returns the conflicting booking details plus up to 3 nearest free same-room slots computed via `SchedulingKernelV1` (BR3.3)); `cancelBooking` (owner before start / admin anytime (BR2.1/BR2.2), already-cancelled idempotent 200, reason stored immutably and forwarded to the audit event (BR2.4), same-TX audit); `listBookings`/`getBooking` (owner-scoped vs admin-all, `page`/`pageSize` clamp ≤100 (BR5.1, SC-u4.2); detail owner-or-admin (BR5.2); employee cross-user filter → 403). Create `src/domain/services/AvailabilityService.ts`: validate range (BR3.2 wholly-outside → 400, straddle → in-hours portion), fan out `RoomServiceV1.getBookings` per active room in parallel with bounded concurrency 10 under one 2 s aggregate deadline (performance design Q3; no partial answers — exceed → 503-class), `SchedulingKernelV1.computeAvailability` per room, room detail enrichment (BR3.1). Create `src/domain/services/ConfigService.ts`: 60 s TTL in-process cache over business hours/holidays/rate-limit values, explicit invalidation on every admin write (performance design Q4); admin-write validation (IANA timezone, end > start → 400). Timeout envelopes: `validateToken` raced against 5 s, `RoomServiceV1` calls against 2 s (security design Q1, reliability design REL-u4.3). Maps to: FR3.4–FR3.9, FR4.1–FR4.4, FR5.1–FR5.4, FR6.1, BR1.2–BR1.5, BR2.1–BR2.4, BR3.1–BR3.3, BR4.1, NFR1.2, REL-u4.3–u4.5.
- [x] **Step 8 — Business logic tests (after Step 7).** Unit tests (no DB — repositories, kernel, audit, auth stubbed): create happy path 201; idempotent replay same payload → 200 original (no second row); replay different payload → 409; overlap conflict → 409 with conflict + suggestions; wholly-out-of-hours create → 400; adjacent booking allowed; cancel by owner before start → 200 and slot freed; cancel by owner after start → 409; cancel by admin in-progress → 200; cancel by non-owner employee → 403; audit failure rolls back the booking (no row, no audit); list employee sees only own; employee cross-user filter → 403; pagination clamp; availability happy path; availability wholly-out-of-hours → 400; fan-out exceeding the 2 s budget → 503-class with no partial answer; config write invalid timezone → 400; cache invalidation on admin write. Maps to: US4.1–US4.5, US5.1–US5.2, US3.1–US3.2, US6.1 acceptance criteria.
- [x] **Step 9 — HTTP endpoints.** Create `src/adapters/http/routes/bookings.ts` (`POST /bookings` with `Idempotency-Key` header, `GET /bookings`, `GET /bookings/{id}`, `DELETE /bookings/{id}`), `src/adapters/http/routes/availability.ts` (`GET /rooms/availability`), `src/adapters/http/routes/config.ts` (`PUT /config/business-hours` admin, holiday CRUD admin + authenticated `GET`, `GET`/`PUT /config/rate-limit` admin write). Create `src/adapters/http/schemas/bookingSchemas.ts` and `src/adapters/http/schemas/configSchemas.ts` (zod boundary validation per SEC-u4.3: UUID key, minute precision, page/pageSize clamp, IANA timezone, holiday shape). Create `src/adapters/http/middleware/bookingRateLimit.ts`: the per-user rate-limit middleware chained after auth on the booking routes — in-process sliding window keyed by validated `userId`, limits and window read from `ConfigService` (Q2 app-edge enforcement, the recorded BR4.4 deviation), emitting `X-RateLimit-Limit/Remaining/Reset` headers and a 429 RFC 7807 response (Contract 7) when the limit is hit. Auth per request: `AuthServiceV1.validateToken` raced against the 5 s budget; invalid → 401, timeout/error → 503-class, never unauthenticated fallback (REL-u4.5). Responses map to the functional-spec RFC 7807 table (400/401/403/404/409), no stack traces (NFR2.5). Maps to: Contract 7, FR7.1, BR1.1, BR4.2–BR4.4, NFR2.1–NFR2.3, Q2.
- [x] **Step 10 — API endpoint tests (after Step 9).** Fastify `inject` unit tests: create unauthenticated → 401; create authenticated → 201 (happy path); create missing/invalid Idempotency-Key → 400; rate limit: 11th request within the window → 429 with `X-RateLimit-*` headers; list unauthenticated → 401; list employee → own only; availability unauthenticated → 401; availability authenticated → 200; config write by employee → 403; config write invalid timezone → 400; cancel unknown booking → 404. Maps to: US3.1–US6.1 acceptance criteria, NFR2.1–NFR2.3.
- [x] **Step 11 — Observability wiring.** Create `src/adapters/observability/bookingMetrics.ts` (`BookingMetrics` on the shared prom-client Registry): counters `bookings_created_total{outcome=success|conflict|rejected|error}`, `bookings_cancelled_total{outcome,canceller_role=owner|admin}`, `booking_requests_failed_total{error_class=unauthorized|forbidden|invalid|conflict|not_found|upstream_timeout|server_error}` (OBS-u4.3) and the `process_uptime_seconds` gauge; increment at the point of outcome in the services/handlers; expose via the existing `GET /metrics` endpoint. Booking request-outcome log lines carry `method`, `path`, `status`, `userId`, `role`, `durationMs`, request ID; domain event lines carry `bookingId`, `userId`, `roomId`, `action`, `outcome` (OBS-u4.1); cancellation reason logged only as present/absent. Maps to: OBS-u4.1, OBS-u4.3, Q6.
- [x] **Step 12 — Health endpoint + app wiring.** Extend `src/adapters/http/routes/health.ts` with `GET /health` (shallow liveness always + `SELECT 1` deep DB check, unauthenticated, exposes no data — OBS-u4.2/REL-u4.2); register booking/availability/config routes and the rate-limit middleware in `src/app.ts` / `src/adapters/http/routes/index.ts`; no new dependencies, no root-level config files (team practice), no new compose/deployment artifacts (infrastructure design Q1: inherited platform). Maps to: OBS-u4.2, REL-u4.2, infrastructure-specification.
- [x] **Step 13 — Documentation and traceability.** Inline doc comments on the public service and repository interfaces; `code-summary.md`, `traceability.json`, `source-manifest.json` per the stage protocol. Maps to: stage outputs.

## Testing Contract

```json
{
  "version": 1,
  "methodology": "test-after",
  "source": "team",
  "ordering": "implement → test",
  "scope": "workshop",
  "test_strategy": "minimal",
  "project_type": "greenfield",
  "applicable_notes": [
    {
      "layer": "org",
      "text": "We treat tests as a first-class deliverable in every Bolt. The specific\nmethodology (TDD, BDD, ATDD, or classic test-after) is affirmed at\npractices-discovery and recorded in `team.md` under this heading with explicit\n`Methodology` and `Ordering` fields; Code Generation resolves those fields\nindependently from coverage, tooling, and scope notes.\n\nWhen no posture has been affirmed, our default per scope is:\n- **Methodology**: test-after\n- **Ordering**: implement each applicable testable layer, then write and run\n  that layer's tests.\n- `mvp`, `enterprise`, `feature`, `infra` add an 80% line-coverage\n  floor and CI execution before merge.\n- `bugfix`, `security-patch` add a targeted regression for the specific\n  bug/vulnerability and require the existing suite to remain green.\n- `express` uses the Minimal strategy: requirement-driven unit tests (one per\n  requirement, with a happy-path floor per component); existing tests remain\n  green.\n- `poc`, `refactor`, `workshop`, `classic` add no extra new-test floor and require the\n  existing suite to remain green.\n\nThe active `Test Strategy` still applies in every scope and determines test\nvolume/types. Scope floors are additive; they never reduce or replace the\nselected strategy.\n\nBuild and Test verifies defined coverage floors and affirmed quality targets;\nthey may not be weakened to make a step pass.\n\nAffirm a stricter posture in `team.md` if the team commits to one."
    },
    {
      "layer": "team",
      "text": "**Org default for `workshop` scope**:\n- **Methodology**: test-after\n- **Methodology evidence**: implement each applicable testable layer, then write and run that layer's tests\n- **Ordering**: implement → test\n- **Scope floors**: `poc`, `refactor`, `workshop`, `classic` add no extra new-test floor; existing suite must remain green\n\n**Team's previously affirmed practice** (team.md):\n- **Methodology**: TDD for domain layer, test-after for adapters/infrastructure\n- **Coverage**: 80% line coverage floor project-wide (additive to selected Test Strategy)\n- **Mutation testing**: Not required for workshop scope\n\n**Affirmed for this project** — **TDD for domain layer, test-after for adapters; 80% line coverage project-wide**:\n\n- **Methodology**: TDD (test-first) for domain layer (booking logic, overlap prevention, cancellation rules); test-after for adapters (database, HTTP, external services)\n- **Methodology evidence**: Write failing test for domain rule → implement minimal code to pass → refactor; for adapters, implement integration then write contract/integration tests\n- **Ordering**: For domain layer: test → implement → refactor. For adapters: implement → test.\n- **Coverage**: 80% line coverage minimum project-wide (additive to selected Test Strategy). Existing test suite must remain green on every merge.\n- **Mutation testing**: Not required for workshop scope.\n\n**Rationale**: The team affirmed this hybrid posture. The domain layer (overlap prevention, cancellation rules) benefits from TDD for correctness; adapters are integration-heavy and suit test-after. 80% coverage floor ensures quality even for workshop scope.\n\n---"
    }
  ],
  "obligations": {
    "strategy": "minimal",
    "strategy_volume": [
      "One verifiable test per requirement at the narrowest effective level.",
      "At least one happy-path unit test per component.",
      "Unit tests are the default; a bugfix/security scope floor may require an integration or E2E regression when that is the narrowest level that reproduces the defect."
    ],
    "scope_floor": [
      "Keep the existing test suite green.",
      "This scope adds no extra new-test floor beyond the selected test strategy."
    ],
    "combination_rule": "Apply every selected-strategy obligation and every scope-floor obligation; neither replaces the other, and a targeted scope regression may add the narrowest necessary test type beyond the strategy default."
  },
  "plan_profile": {
    "methodology": "test-after",
    "runner_step": "Bootstrap the minimal test runner/configuration and record the exact unit-scoped command.",
    "runner_ready_before_first_test": true,
    "testable_layers": [
      "Data model / database behavior",
      "Repository / data access",
      "Business logic",
      "API / endpoint",
      "Frontend behavior"
    ],
    "steps": [
      "Project structure and production configuration skeleton.",
      "Bootstrap the minimal test runner/configuration and record the exact unit-scoped command.",
      "Data model / database behavior - implement.",
      "Data model / database behavior - write and run its tests after implementation.",
      "Repository / data access - implement.",
      "Repository / data access - write and run its tests after implementation.",
      "Business logic - implement.",
      "Business logic - write and run its tests after implementation.",
      "API / endpoint - implement.",
      "API / endpoint - write and run its tests after implementation.",
      "Frontend behavior - implement.",
      "Frontend behavior - write and run its tests after implementation.",
      "Environment/build configuration.",
      "Documentation and traceability."
    ]
  },
  "input_sha256": "sha256:62e7791f2e208d9595e244440f217fdef2a0bcd128d1989a6d9addbd584483ca",
  "contract_sha256": "sha256:2cd995aeabea929348d338bf0b7fe176d2dbf80e87ae969cb2574889b3117945"
}
```

No frontend layer applies (API-only unit, CON4). The `Frontend behavior` plan-profile entries are omitted as genuinely inapplicable.
