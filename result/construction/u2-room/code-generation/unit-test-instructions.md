# Unit Test Instructions — u2-room (RoomUnit)

> Testing Contract: test-after (implement → test per layer), strategy Minimal, workshop scope
> Framework: vitest (workspace, ^2.1.0 per the monorepo root pin) with `@vitest/coverage-v8`; Testcontainers for PostgreSQL integration tests
> Layout: npm-workspaces monorepo — this unit lives at `apps/api/` in `repos/meeting-room-booking-app/` (integration approved 2026-12-14)

## Test framework setup

- Root `vitest.workspace.ts` discovers `apps/*/vitest.config.ts`; `apps/api/vitest.config.ts` defines two projects: `unit` (`apps/api/tests/unit/**/*.test.ts`, no I/O, pure domain + fastify inject) and `integration` (`apps/api/tests/integration/**/*.test.ts`, Testcontainers PostgreSQL 16)
- This unit adds test files under the existing `tests/unit/` and `tests/integration/` trees; no runner reconfiguration is needed
- Testcontainers pulls `postgres:16` — Docker must be available on the machine running integration tests (same prerequisite as the staging VM)

## How to run THIS UNIT's tests

Exact commands, runnable as written from the workspace root:

```
npm --prefix repos/meeting-room-booking-app/apps/api run test:unit
npm --prefix repos/meeting-room-booking-app/apps/api run test:integration
```

(`apps/api` scripts: `test:unit` → `vitest run --project unit`; `test:integration` → `vitest run --project integration`. Both are scoped to this unit's test directories only.)

## Expected coverage targets

- **80% line coverage floor** — team rule, project-wide; Build and Test measures it on the full assembled suite. A Unit-scoped run does not judge that floor: if the Unit-scoped command exits non-zero only on the coverage threshold with every selected test passing, record it as such — it is not a failed test. Keep any coverage-threshold run in a command of its own.
- Minimal strategy volume for this unit: ~17 tests (4 data-model/repository integration covering BR2.3/BR2.4/BR2.9, ~6 domain unit tests, ~10 API unit tests incl. shared cases — one verifiable test per requirement behavior, happy-path floor per component).

## Mocking / stubbing guidance

- Domain (`RoomService`) tests: stub `RoomRepository` and the auth contract; the service logic (BR2.3/BR2.4/BR2.6 ordering, error mapping) is what is under test
- Repository and data-model tests: real PostgreSQL via Testcontainers; no query mocking
- API tests: Fastify `inject` with `AuthServiceV1.validateToken` stubbed to return the role under test (the auth mapping behavior itself is exercised by the 401 case); repository stubbed where only HTTP mapping is exercised
- Time-sensitive tests (BR2.4 "has not ended yet"): inject the clock (constructor/parameter clock) rather than sleeping

## Test data management

- Fixtures in `tests/fixtures/rooms.ts` (active/deactivated rooms, blocking and ended bookings for BR2.4)
- Each integration test gets a clean schema via per-test migration or TRUNCATE in beforeEach; containers are reused per file (Testcontainers Ryuk cleanup after)
- Integration tests that exercise BR2.4 create their own bookings rows in the shared `bookings` table (test-only inserts; u4-booking owns the table in production)

## Not run in this stage

- Tests are written and run locally in this stage (no CI platform exists); Build and Test re-runs the commands above and measures the 80% floor on the assembled project
