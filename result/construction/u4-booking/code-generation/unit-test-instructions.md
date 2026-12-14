# Unit Test Instructions — u4-booking (BookingUnit)

> Testing Contract: test-after (implement → test per layer), strategy Minimal, workshop scope
> Framework: vitest (workspace, ^2.1.0 per the monorepo root pin) with `@vitest/coverage-v8`; Testcontainers for PostgreSQL integration tests
> Layout: npm-workspaces monorepo — this unit lives at `apps/api/` in `repos/meeting-room-booking-app/` (integration approved 2026-12-14)

## Test framework setup

- Root `vitest.workspace.ts` discovers `apps/*/vitest.config.ts`; `apps/api/vitest.config.ts` defines the projects: `unit` (`apps/api/tests/unit/**/*.test.ts`, no I/O, pure domain + fastify inject) and `integration` (`apps/api/tests/integration/**/*.test.ts`, Testcontainers PostgreSQL 16)
- This unit adds test files under the existing `tests/unit/` and `tests/integration/` trees; no runner reconfiguration is needed
- Testcontainers pulls `postgres:16` — Docker must be available on the machine running integration tests (same prerequisite as the staging VM)

## How to run THIS UNIT's tests

Exact commands, runnable as written from the workspace root (this unit's test files only — the file list is explicit so no other unit's tests are pulled in):

```
npm --prefix repos/meeting-room-booking-app/apps/api run test:unit -- tests/unit/domain/bookingService.test.ts tests/unit/domain/availabilityService.test.ts tests/unit/domain/configService.test.ts tests/unit/api/bookingsApi.test.ts tests/unit/api/availabilityApi.test.ts tests/unit/api/configApi.test.ts
npm --prefix repos/meeting-room-booking-app/apps/api run test:integration -- tests/integration/bookingDataModel.test.ts tests/integration/bookingRepository.test.ts
```

(`apps/api` scripts `test:unit` / `test:integration` run the whole `unit` / `integration` projects of the package, which include the previously-merged units' tests; the commands above are the exact unit-scoped file-filtered form this stage's review and Build and Test use.)

## Expected coverage targets

- **80% line coverage floor** — team rule, project-wide; Build and Test measures it on the full assembled suite (`vitest run --coverage` in `apps/api`, thresholds configured in `vitest.config.ts`). A Unit-scoped run does not judge that floor: if a Unit-scoped command exits non-zero only on the coverage threshold with every selected test passing, record it as such — it is not a failed test. Keep any coverage-threshold run in a command of its own.
- Minimal strategy volume for this unit: ~24 tests — one verifiable test per requirement behaviour (FR3.2–FR3.9, FR4.1–FR4.4, FR5.1–FR5.4, FR6.1 same-TX audit, FR7.1 endpoints) plus the happy-path floor per component (BookingService, AvailabilityService, ConfigService, bookings API, availability API, config API), and integration tests for the data model and repositories.

## Mocking / stubbing guidance

- Domain (`BookingService`, `AvailabilityService`, `ConfigService`) tests: stub `BookingRepository`/`ConfigRepository`, `RoomServiceV1`, `AuditServiceV1`, and the auth contract; the service logic (idempotency ordering, kernel calls, same-transaction audit, fan-out budget, cache invalidation) is what is under test
- Kernel usage: `SchedulingKernelV1` is a pure build-time import from `packages/scheduling` — use it directly in domain tests (it is already covered by its own suite; domain tests assert the wiring, not the kernel math)
- Repository and data-model tests: real PostgreSQL via Testcontainers; no query mocking
- API tests: Fastify `inject` with `AuthServiceV1.validateToken` stubbed to return the role under test (the 401 case exercises the unauthenticated mapping); repositories stubbed where only HTTP mapping is exercised
- Time-sensitive tests (owner-cancel window BR2.1, 2 s fan-out budget): inject the clock/timeout rather than sleeping
- Rate-limit tests: inject a tiny window (e.g. 60 000 ms window with 1/min override via a stubbed `ConfigService`) rather than waiting real time

## Test data management

- Fixtures extended in `tests/fixtures/` (bookings rows, business-hours config, holiday entries, rate-limit config)
- Each integration test gets a clean schema via per-test migration or TRUNCATE in beforeEach; containers are reused per file (Testcontainers Ryuk cleanup after)
- The `bookings` table is this unit's production table — test-only inserts clean up after themselves (TRUNCATE per test)

## Not run in this stage

- Tests are written and run locally in this stage (no CI platform exists); Build and Test re-runs the commands above and measures the 80% floor on the assembled project
