# Unit Test Instructions — u5-audit (AuditUnit)

> **Test strategy**: Minimal (workshop scope — requirement-driven unit tests, happy-path floor per component; scope adds no extra floor)
> **Testing Contract methodology**: test-after — each layer's tests are written and run after that layer's implementation

## Framework Setup

- Runner: **Vitest** (the monolith's configured runner in meeting-room-booking-app)
- Config: the monolith's `vitest.config.ts`; this unit's tests live under `test/audit/`
- No new dependencies are introduced by this unit

## How to Run THIS UNIT's Tests

Exact unit-scoped command (runs from the meeting-room-booking-app repo root, as written):

```bash
npx vitest run test/audit --reporter=dot
```

This command is runnable before the first test step (Step 2 verifies the include resolution; an empty directory at that point is a passing readiness check, not a failing run).

With a name filter for a single layer when needed:

```bash
npx vitest run test/audit/audit.service.test.ts --reporter=dot
```

## Expected Coverage Targets

- Unit tests: 8 tests across 3 files — `audit.repository.test.ts` (schema shape + query behaviour), `audit.service.test.ts` (event mapping + fail-fast), `audit.routes.test.ts` (endpoint behaviour with mocked auth)
- Per-requirement mapping: FR6.1 (create + cancel rows), FR6.2 (entry shape/filters), FR6.3 (admin-only), plus happy-path floor for the AuditComponent
- Project-wide 80% line coverage floor (team Testing Posture): **not judged by this unit's command** — Build and Test measures it on the full suite of the assembled project. If this command's runs are given a coverage flag, run it in a command of its own: a threshold failure on the unit-scoped run with every selected test passing is not a failed test and is recorded as such.

## Mocking / Stubbing Guidance

- `AuthServiceV1` (Contract 6) is stubbed at the route layer: admin / employee / invalid-token cases
- Database tests (repository layer) run against a real PostgreSQL instance (the compose service from the infrastructure specification) so CHECK constraints, the UNIQUE index on `idempotency_key`, and the ORDER BY/OFFSET behaviour are exercised on the real engine — set `DATABASE_URL` from the staging `.env`-shaped local env file; no credential in code
- The caller's transaction connection in `audit.service.test.ts` is a real connection from the test pool: the fail-fast test wraps the call in a transaction and asserts the throw propagates (BR1.3)
- Logging is a thin test double capturing the `audit_write` line's fields

## Test Data Management

- Each test file seeds its own rows inside its transactions; the repository tests use explicit UUIDs and UTC timestamps built with helpers in `test/audit/helpers.ts` (created in Step 4)
- Rows are rolled back by the test transaction (tests never commit) — matching the append-only, indefinite-retention production posture (BR1.8) with no test-data cleanup job
- Filter tests: seed rows with distinct rooms, users, actions and date spreads so AND-combination behaviour (BR2.2) is distinguishable from OR

## Command Scope Rule

Every command above is scoped to `test/audit` only. Build and Test executes every unit's commands; no bare project-wide test command appears in this file.