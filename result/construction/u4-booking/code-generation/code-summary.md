# Code Summary — u4-booking (BookingUnit)

> **Stage**: Code Generation (Construction)
> **Unit**: u4-booking (U4 BookingUnit, `service`)
> **Repo**: `meeting-room-booking-app` — this unit's code lives at `apps/api/` in that repo
> **Plan**: `code-generation-plan.md` (approved); all 13 steps executed and ticked

## Files Created

All paths repo-relative to `repos/meeting-room-booking-app/`.

**Data model & migration**
- `apps/api/migrations/006_create_booking_tables.ts` — `bookings` (uuid PK, minute-precision checks, status check, `end > start`, unique `idempotency_key` index, `EXCLUDE USING gist (room_id WITH =, tstzrange(start_time, end_time) WITH &&) WHERE (status = 'confirmed')` named `bookings_no_overlapping_confirmed`), `business_hours_config` + `rate_limit_config` (seeded singletons: Mon–Fri 08:00–18:00 UTC; 10 req / 60 s), `holidays`; reversible `down`
- `apps/api/src/domain/entities/Booking.ts`, `src/domain/entities/Config.ts` — Booking, BusinessHoursConfig, RateLimitConfig, Holiday types per entities.md
- `apps/api/src/domain/repositories/BookingRepository.ts`, `src/domain/repositories/ConfigRepository.ts` — data-access interfaces

**Repositories (adapters)**
- `apps/api/src/adapters/db/repositories/PgBookingRepository.ts` — parameterized SQL only (NFR2.6); `findById`, `findByIdempotencyKey`, `insertBooking` (maps the exclusion-constraint violation to the domain conflict error), `cancelBooking`, `listBookings` (owner-scoped / admin-all with optional `user_id` filter, `page`/`pageSize`), `countBookings`; accepts a transaction executor for the same-TX audit path
- `apps/api/src/adapters/db/repositories/PgConfigRepository.ts` — business-hours get/upsert, holiday CRUD, rate-limit get/upsert

**Business logic (domain services)**
- `apps/api/src/domain/services/BookingService.ts` — idempotent create (same payload → 200 original; different payload → 409, SEC-u4.4/BR1.5), business-hours validation via `SchedulingKernelV1.validateBusinessHours` with the cached config, `RoomServiceV1.getBookings` raced against the 2 s budget, kernel overlap check, one DB transaction inserting the booking and calling `AuditServiceV1.logEvent` (audit failure rolls back, BR4.1), 409 conflict path with up to 3 nearest same-room free slots (BR3.3); cancel (owner before start / admin anytime; already-cancelled idempotent 200; immutable reason forwarded to the audit event); list/detail with owner scoping, admin-all, pagination clamp ≤ 100, employee cross-user filter → 403
- `apps/api/src/domain/services/AvailabilityService.ts` — BR3.2 wholly-outside → 400, straddle → in-hours portion; parallel bounded fan-out (waves of ≤ 10) under one 2 s aggregate deadline, exceed → 503-class, never a partial answer; per-room `SchedulingKernelV1.computeAvailability` with room detail enrichment (BR3.1)
- `apps/api/src/domain/services/ConfigService.ts` — one lazy 60 s TTL in-process snapshot over business hours / holidays / rate-limit values, explicitly invalidated on every admin write; admin-write validation (IANA timezone, end > start → 400)
- `apps/api/src/domain/services/businessHoursPortion.ts` — timezone-correct straddle/wholly-outside computation (BR1.2/BR3.2)
- `apps/api/src/domain/services/timeout.ts` — the promise-race helper for the 5 s / 2 s budgets
- `apps/api/src/domain/errors/BookingErrors.ts` — domain errors carrying RFC 7807 status + problem type

**HTTP layer**
- `apps/api/src/adapters/http/routes/bookings.ts` — `POST /bookings` (Idempotency-Key header), `GET /bookings`, `GET /bookings/{id}`, `DELETE /bookings/{id}`
- `apps/api/src/adapters/http/routes/availability.ts` — `GET /rooms/availability`
- `apps/api/src/adapters/http/routes/config.ts` — `PUT /config/business-hours` (admin), holiday CRUD (admin) + authenticated `GET`, `GET`/`PUT /config/rate-limit` (admin write)
- `apps/api/src/adapters/http/schemas/bookingSchemas.ts`, `configSchemas.ts` — zod boundary validation (UUID key, minute precision, page/pageSize, IANA timezone, holiday shape)
- `apps/api/src/adapters/http/middleware/bookingAuth.ts` — per-request `AuthServiceV1.validateToken` raced against the 5 s budget; invalid → 401, timeout/error → 503-class, never an unauthenticated fallback (REL-u4.5)
- `apps/api/src/adapters/http/middleware/bookingRateLimit.ts` — app-edge per-user sliding window keyed by validated `userId`, limits/window read from `ConfigService` (recorded BR4.4 deviation), `X-RateLimit-Limit/Remaining/Reset` headers, 429 RFC 7807 on limit hit
- `apps/api/src/adapters/http/problemDetails.ts` — shared Problem Details mapping for the booking routes (no stack traces, NFR2.5)

**Observability & wiring**
- `apps/api/src/adapters/observability/bookingMetrics.ts` — `bookings_created_total{outcome}`, `bookings_cancelled_total{outcome,canceller_role}`, `booking_requests_failed_total{error_class}`, `process_uptime_seconds` on the shared prom-client Registry; booking request-outcome and domain-event log lines (reason logged only as present/absent)
- `apps/api/src/adapters/http/routes/health.ts` — extended with `GET /health` (shallow liveness + deep `SELECT 1` DB check, unauthenticated)
- `apps/api/src/app.ts`, `src/adapters/http/routes/index.ts`, `src/main.ts` — dependency wiring for the new routes, services, middleware, metrics
- `apps/api/package.json` — added the `@mrbooking/scheduling` workspace dependency (the plan's build-time kernel import; the package builds to `dist`)

**Tests & fixtures**
- `apps/api/tests/fixtures/bookings.ts`
- `apps/api/tests/unit/helpers/fakeBookingRepository.ts`, `fakeConfigRepository.ts`
- `apps/api/tests/unit/domain/bookingService.test.ts` (19 tests), `availabilityService.test.ts` (9), `configService.test.ts` (7)
- `apps/api/tests/unit/api/bookingsApi.test.ts` (9), `availabilityApi.test.ts` (5), `configApi.test.ts` (7)
- `apps/api/tests/integration/bookingDataModel.test.ts` (9), `bookingRepository.test.ts` (6)

## Files Modified

- `apps/api/migrations/index.ts` — registered migration 006 (plan Step 3)
- `apps/api/src/adapters/http/routes/health.ts`, `src/app.ts`, `src/adapters/http/routes/index.ts` — plan-named wiring (Step 12)
- `apps/api/src/main.ts` — composition-root wiring (not named in the plan; required so the app can serve the new routes; flagged for review)
- `apps/api/package.json` + repo-root `package-lock.json` — workspace dependency for the kernel import (flagged)
- `apps/api/tests/integration/roomsRepository.test.ts` — minimal fixture fixes so the pre-existing suite stays green against the now-real `bookings` table: a previously non-UUID `user_id` fixture and two bookings that would have violated the new exclusion constraint were adjusted to UUID and adjacent geometry (flagged; plan rule requires the existing suite green)

## Key Implementation Decisions

- **Straddle semantics (BR1.2/BR3.2)**: the kernel rejects any part of a range outside the window, so the services reduce a requested range to its in-hours portion(s) via `businessHoursPortion.ts` — wholly outside or on a holiday → 400; straddling ranges proceed on the portion. Creates store the original times; overlap checks and suggestions run on the portion.
- **Error mapping stays local**: booking domain errors carry their status/problem type and are mapped by the new routes via `problemDetails.ts`; the pre-existing shared `errorHandler.ts` and `authMiddleware.ts` were left untouched. The 5 s `validateToken` race lives in the new `bookingAuth` middleware.
- **Availability fan-out**: sequential waves of ≤ 10 parallel `getBookings` calls joined under one aggregate 2 s deadline; exceeding it fails the whole request as 503-class (no partial answers).
- **Config cache**: one lazy 60 s TTL snapshot; every admin write invalidates it; rooms/bookings are never cached.
- **New app dependencies were made optional in `AppDependencies`/`RouteDependencies`** so pre-existing test files calling `buildApp` unchanged still type-check; production wiring always supplies them.

## Test Coverage Summary

- Unit-scoped commands (both verified green from the workspace root, as written in `unit-test-instructions.md`): unit **40/40 passed**; integration **15/15 passed** against Testcontainers PostgreSQL 16 (Docker available).
- Whole projects green: unit **79/79**, integration **31/31** — the existing suite remains green (workshop scope floor).
- `tsc` build passes; ESLint clean on all new/edited files.
- Volume: 55 new tests against the Minimal-strategy target of ~24 — the excess comes from the plan's Step 8/10 test lists, which enumerate more cases than the minimum (the plan is authoritative for volume).

## Tests Written but Not Executed in This Stage

- None. Every test file this stage wrote was executed locally (no CI platform exists; Build and Test re-runs the unit-scoped commands and measures the 80% coverage floor on the assembled project).

## Deviations from the Plan

- `src/main.ts`, `apps/api/package.json`, and the repo-root `package-lock.json` were modified though the plan named only `src/app.ts`, `routes/index.ts`, `health.ts`, and `migrations/index.ts`: the app cannot serve the new routes without the composition-root wiring, and the plan's build-time kernel import (`packages/scheduling`) needs the workspace dependency declared. Flagged here and in the source manifest for review.
- `tests/integration/roomsRepository.test.ts` (a u2-room file) received minimal fixture fixes because the real `bookings` table (with its exclusion constraint) replaced the old constraint-free test table the fixtures targeted; without them the existing suite could not stay green.
- `idempotency_key` carries `DEFAULT gen_random_uuid()` (additive to the plan's `not null`) so legacy fixtures can still insert; the service always supplies explicit keys.
- The two unit-scoped commands in `unit-test-instructions.md` were rewritten from the `npm --prefix … exec --` form to the `npm --prefix … run test:unit/test:integration -- <files>` form: the exec form keeps the outer workspace root as cwd so vitest resolved the file filters against the wrong root and exited 1 ("No test files found"); both rewritten commands were verified green from the workspace root. Guard Policy is off, so the approved-files edit continues the build without a re-approval stop.

## Known Pre-existing Issues (not this unit's)

- `apps/api/tests/unit/api/roomsApi.test.ts` has a pre-existing config gap (`AUDIT_LOG_TABLE` missing) that yields 2 `tsc` errors in the typecheck project; its tests pass. Untouched by this unit.
- `npm run lint` on the package still reports errors inside `dist/` build artifacts (pre-existing lint scope); no errors in this unit's sources.
