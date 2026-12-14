# Code Generation Plan — u2-room (RoomUnit)

## Summary

- Builds: RoomUnit inside `apps/api` — the Room entity, `RoomServiceV1` contract, room repository/service, five room HTTP routes with auth/validation, room observability wiring, migration `004_create_rooms`, and their tests (test-after, per the Testing Contract)
- Touches: `repos/meeting-room-booking-app/apps/api/` — new `migrations/004_create_rooms.ts`, `src/domain/{entities,contracts,repositories,services}`, `src/adapters/http/{routes,schemas}`, room test files under `tests/`, and small edits to existing shared wiring (`app.ts` route registration, `src/adapters/observability/metricsHooks.ts` room route label + conflict counter)
- Tests: ~17 vitest tests (Minimal strategy: requirement-driven, one per requirement behavior + happy-path floor per component) — unit tests for domain/API behavior, integration tests for data model and repository against real PostgreSQL (Testcontainers)

## Traceability

Each step maps to its story/requirement. Sources: functional-spec.md (WF2.1–WF2.6), rules.md (BR2.1–BR2.9), entities.md, security-design.md, performance-design.md, observability-design.md, contract-summary.md (Contracts 2, 5, 7).

## Steps

- [x] **Step 1 — Room module skeleton (data model + contract types).** Create `src/domain/entities/Room.ts` (Room entity: room_id UUID, name ≤100, capacity 1–1000, location ≤200, status enum active|deactivated — entities.md) and `src/domain/contracts/RoomServiceV1.ts` (Contract 2 interfaces: `getRooms()`, `getBookings(roomId, start, end)`, Room/Booking shapes; exported for u4-booking). Maps to: FR2.2, WF2.6, Contract 2. *(test-after: implementation only; tests come with Step 4)*
- [x] **Step 2 — Verify test runner readiness.** Existing vitest workspace projects (`unit`, `integration`) already cover this unit's test paths; verify the unit-scoped commands from `unit-test-instructions.md` run green on the current suite before the first new test. Maps to: Testing Contract runner step.
- [x] **Step 3 — Database migration.** Create `migrations/004_create_rooms.ts`: `rooms` table (room_id uuid PK, name varchar(100) not null, capacity integer not null check 1–1000, location varchar(200) not null, status text not null default 'active' check in ('active','deactivated')) plus the partial unique index `ON rooms (lower(btrim(name))) WHERE status = 'active'` for BR2.3 (entities.md, BR2.3, Q1). Maps to: FR2.2, BR2.3.
- [x] **Step 4 — Data model tests (after Step 3).** Integration test: migration creates the table and index; inserting two active rooms with case-insensitively-equal trimmed names violates the partial index; a deactivated duplicate is allowed; deactivated rows keep the index from blocking re-activation collisions correctly. Maps to: BR2.3, FR2.2.
- [x] **Step 5 — Repository layer.** Create `src/domain/repositories/RoomRepository.ts` (parameterized queries only, NFR2.11.1): `listActive(page, pageSize)` ordered by name (WF2.1), `findActiveById`, `findById` (incl. deactivated for write paths), `insert`, `update`, `softDeactivate`, `findActiveByNameNormalized` (BR2.3 check inside the write transaction), `findUnendedBookings(roomId, now)` (BR2.4: any booking with end_time > now) and `findConfirmedBookingsInRange(roomId, start, end)` (BR2.9: status=confirmed AND end_time > start AND start_time < end, end-exclusive, reading the shared bookings table, Q6). Uses the shared pool from `src/adapters/db/pool.ts`. Maps to: WF2.1–WF2.5, BR2.3, BR2.4, BR2.9, NFR2.11.1.
- [x] **Step 6 — Repository tests (after Step 5).** Integration tests against Testcontainers PostgreSQL: list ordering + pagination clamp behavior at repository level; active-name lookup case-insensitivity; unended-bookings query includes in-progress bookings and excludes ended ones; confirmed-overlap query end-exclusive semantics. Maps to: BR2.3, BR2.4, BR2.9, FR3.6.
- [x] **Step 7 — Business logic.** Create `src/domain/services/RoomService.ts`: create (validate BR2.7 → name check BR2.3 → insert in one transaction, NFR3.3), update (lookup BR2.8 → validate → re-activation name check BR2.6 → update), deactivate (lookup BR2.8 → unended-bookings check BR2.4 → set deactivated), `getRooms()` (active rooms, empty array when none — never fail on empty, NFR3.5), `getBookings(roomId, start, end)` (empty array for unknown room/no matches — database errors propagate, NFR3.3.2). Maps to: WF2.3–WF2.6, BR2.3–BR2.6, BR2.8, BR2.9, NFR3.3, NFR3.5.
- [x] **Step 8 — Business logic tests (after Step 7).** Unit tests (no DB — repository stubbed): create happy path; create with duplicate active name (409 domain error); create with invalid fields (400 domain error); deactivate with blocking bookings (409 with blocking list); deactivate with none (success); update re-activation name collision (409); getBookings empty for unknown room vs error propagation; getRooms empty catalog. Maps to: WF2.3–WF2.6, BR2.3, BR2.4, BR2.6, NFR3.3.2.
- [x] **Step 9 — HTTP endpoints.** Create `src/adapters/http/routes/rooms.ts` (register the five routes on the existing Fastify app) and `src/adapters/http/schemas/rooms.ts` (zod: BR2.7 field limits; pagination `page` ≥ 1 with fallback, `pageSize` clamped to 100 — NFR2.11.2). Auth per request: `AuthServiceV1.validateToken` called as a plain synchronous in-process call (Q2 security-design decision) — thrown auth error mapped to 401 ProblemDetails; role check on writes → 403 `"Admin access required"` (BR2.1, BR2.2, NFR2.8, NFR2.9). Responses: 200 list with pagination envelope (`rooms`, `page`, `pageSize`, `total`), 200 detail, 201 create, 404 unknown/deactivated (BR2.8, BR2.5), 409 name collision or blocking bookings (BR2.3, BR2.4), 400 validation errors (AC2.3.2), all errors RFC 7807 ProblemDetails via the existing error handler, no stack traces (NFR2.12). Map to: WF2.1–WF2.5, FR7.1.
- [x] **Step 10 — API endpoint tests (after Step 9).** Fastify `inject` unit tests: list unauthenticated → 401; list authenticated → 200 envelope (empty catalog → empty rooms, total 0 — AC2.1.3); list pagination beyond last page → empty rooms with correct total; detail deactivated → 404; create by employee → 403; create invalid body → 400 with errors; create duplicate active name → 409; update re-activation collision → 409; deactivate blocked → 409 with blocking list; deactivate success → 200 and room hidden. Maps to: US2.1–US2.5 acceptance criteria, BR2.1, BR2.2, BR2.5, BR2.7, BR2.8.
- [x] **Step 11 — Observability wiring.** Extend `src/adapters/observability/metricsHooks.ts`: register the five room routes in the shared per-request metrics middleware with a room route label (Q3 observability-design decision); add the named deactivation-conflict counter (`room_deactivation_conflicts_total` with cause label `blocking_bookings`|`name_collision`) incremented in the room handlers (NFR-OBS-3); ensure room request logs carry `room_id` (NFR-OBS-5). Maps to: NFR-OBS-1–5.
- [x] **Step 12 — App wiring + environment/build configuration.** Register room routes in `src/app.ts`; no new configuration files, no root-level config (team practice); no new dependencies (all needed packages already in `apps/api/package.json`). Maps to: infrastructure-specification (inherit as-is, Q1).
- [x] **Step 13 — Documentation and traceability.** Inline doc comments on the public interface and service; `code-summary.md`, `traceability.json`, `source-manifest.json` per the stage protocol. Maps to: stage outputs.

## Assumptions

None — every data-model element above is named by an upstream artifact (entities.md, rules.md, contract-summary.md, observability-design.md). The counter name `room_deactivation_conflicts_total` is the concrete realization of NFR-OBS-3's "named counter", not a new element.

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
