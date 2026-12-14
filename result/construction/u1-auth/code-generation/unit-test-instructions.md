# Unit Test Instructions — u1-auth (AuthUnit)

> Testing Contract: test-after (implement → test per layer), strategy Minimal, workshop scope
> Framework: vitest (workspace, ^2.1.0 per the monorepo root pin) with `@vitest/coverage-v8`; Testcontainers for PostgreSQL integration tests
> Layout: npm-workspaces monorepo — this unit lives at `apps/api/` in `repos/meeting-room-booking-app/` (integration approved 2026-12-14)

## Test framework setup

- Root `vitest.workspace.ts` (the leader's) discovers `apps/*/vitest.config.ts`; `apps/api/vitest.config.ts` defines two projects: `unit` (`apps/api/tests/unit/**/*.test.ts`, no I/O, pure domain + fastify inject) and `integration` (`apps/api/tests/integration/**/*.test.ts`, Testcontainers PostgreSQL 16)
- `@node-rs/bcrypt` used in tests exactly as in production (cost 12)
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
- Minimal strategy volume for this unit: 14 tests (4 data-model integration, 4 repository integration, 8 domain/API unit) — one verifiable test per requirement behavior, happy-path floor per component.

## Mocking / stubbing guidance

- Domain tests: no mocks — TokenService/TokenStore logic is pure over `jose` + `@node-rs/bcrypt`
- Repository and data-model tests: real PostgreSQL via Testcontainers; no query mocking
- API tests: Fastify `inject` with the DB pool stubbed where the behavior under test is HTTP mapping (e.g., /health/ready DB failure); CredentialService stubbed where only routing/mapping is exercised
- Clock-sensitive tests (token expiry, lockout windows): inject the clock (vi.setSystemTime / constructor clock parameter) rather than sleeping

## Test data management

- Fixtures in `tests/fixtures/users.ts` (employee/admin/plain users with pre-computed bcrypt hashes at cost 12, generated once per run — cost 12 keeps this fast enough)
- Each integration test gets a clean schema via per-test migration or TRUNCATE in beforeEach; containers are reused per file (Testcontainers Ryuk cleanup after)

## Not run in this stage

- Tests are written and run locally in this stage (no CI platform exists — Q5); Build and Test re-runs the commands above and measures the 80% floor on the assembled project
