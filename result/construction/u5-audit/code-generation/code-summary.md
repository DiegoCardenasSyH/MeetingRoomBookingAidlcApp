# Code Summary — u5-audit (AuditUnit)

Conversation language: English.

## Files created / modified

All paths repo-relative to **meeting-room-booking-app** (`repos/meeting-room-booking-app`):

### Created

- `apps/api/src/audit/audit.service.ts` — `AuditServiceV1` (Contract 4) + `AuditEvent` types; `logEvent` maps each event variant to the schema-encoded row shape, executes one parameterized INSERT on the caller's transaction connection, fail-fast one attempt (BR1.3, Q1=A), emits the `audit_write` structured line (`outcome: inserted|insert_failed`); reason text is never echoed (BR1.7)
- `apps/api/src/audit/audit.repository.ts` — `insertAuditRow` (single parameterized INSERT on the caller's connection, NFR3.1) and `selectAuditRows` (AND-combined optional filters BR2.2, `ORDER BY timestamp DESC` BR2.1, OFFSET/LIMIT, parameterized COUNT for `total`); no UPDATE/DELETE code path exists (BR1.4); the table-name identifier is validated before interpolation
- `apps/api/src/audit/audit.routes.ts` — admin-only `GET /audit` (Contract 6 auth → 401/403, zod parameter validation → 400, Contract 7 `AuditLogEntry` + `Pagination`, empty result = 200 `[]`, RFC 7807 with generic detail NFR2.8, `audit_query` log line)
- `apps/api/src/audit/audit.mapper.ts` — DB row → `AuditLogEntry`, variant fields only where the action allows
- `apps/api/migrations/005_create_audit_log.ts` — `audit_log` table: UUID PK, `user_id`/`room_id`/`action`/`start_time`/`end_time` NOT NULL, nullable-UNIQUE `idempotency_key`, nullable `cancelled_by`/`reason`, generated `timestamp`; combined shape CHECK (BookingCreated requires `idempotency_key`, forbids `cancelled_by`/`reason`; BookingCancelled forbids `idempotency_key`, requires `cancelled_by` — BR1.7, FR6.1); `start_time < end_time`; UNIQUE `idempotency_key`; `idx_audit_log_timestamp` on `timestamp DESC` (BR2.1, Q2=A)
- `apps/api/src/db/roles/005-audit-role.sql` — audit-scoped owner role owns table + index; application role granted INSERT + SELECT only, UPDATE/DELETE revoked (BR1.4)
- `apps/api/test/audit/helpers.ts` — UUID/UTC-timestamp test data builders, transaction-scoped seeding (rows never committed)

### Modified

- `apps/api/migrations/index.ts` — migration 005 registered in the run order
- `apps/api/src/config/schema.ts` — `AUDIT_LOG_TABLE` (default `audit_log`) added to the monolith config schema
- `apps/api/src/app.ts` — route registration only (the plan's only shared-file change)
- `apps/api/vitest.projects.ts` — `audit` Vitest project added so the monolith runner resolves `test/audit/**`
- `apps/api/tests/unit/api/authApi.test.ts` — config-literal assertions extended for `AUDIT_LOG_TABLE`, forced by the schema addition

## Key implementation decisions

- **Layout mapping**: the plan's `src/...` monolith-relative paths map onto the actual monolith at `apps/api`; the `.sql` migration became a TypeScript migration following the monolith's existing `003_create_audit_logs.ts` style, keeping the plan's 005 number (001–003 exist; 004 left free for parallel units). The new table is `audit_log` — distinct from the auth-event `audit_logs` table of migration 003.
- **Same-transaction without a connection in Contract 4's signature**: `AuditService` is constructed bound to the caller's transaction client; an additive optional `context.requestId` parameter carries the log line's correlation id.
- **One combined CHECK** encodes both shape rules (the plan's singular "a CHECK"): two unconditional CHECKs would be jointly unsatisfiable.
- **DB tests on the real engine**: the test instructions' sanctioned route — real PostgreSQL 16 via `DATABASE_URL` from a disposable local container (started and removed during the build). The monolith's testcontainers helper was not used because `@testcontainers/postgresql` is declared but not installed in this clone; `npm ci` restored the lockfile state so the named unit command could run at all — no new dependency was introduced.

## Test coverage summary

- 16 unit tests across 4 files under `apps/api/test/audit/` (repository shape + filters/pagination, service mapping + fail-fast, routes auth/validation/pagination with a stubbed `AuthServiceV1`)
- Unit-scoped command from `unit-test-instructions.md`: `npx vitest run test/audit --reporter=dot` — **16/16 passing**
- The plan's test instructions say "8 tests across 3 files"; the plan's own Steps 4/6/8/10 enumerate 16 distinct cases, and the enumerated cases were built (Minimal strategy is a floor, so the extra cases exceed it rather than fall short of it)
- Lint and typecheck clean; the pre-existing unit suite remains green (19/19), including the extended `authApi.test.ts`

## Tests written but not executed in this stage

- None. Every test this unit wrote ran under the unit-scoped command. The project-wide 80% line-coverage floor is deliberately not judged by the unit-scoped command (per `unit-test-instructions.md`); Build and Test measures it on the full assembled suite.

## Deviations from the plan

- The plan's file paths were mapped to the monolith's real layout (`apps/api/...`), and the SQL migration became a TypeScript migration matching the monolith's migration convention — schema content, step order, and numbering are unchanged from the approved plan.
- `apps/api/tests/unit/api/authApi.test.ts` (an auth-unit file) needed its config-literal assertions extended because `AUDIT_LOG_TABLE` joined the config schema; the alternative was a broken suite. Listed in `source-manifest.json` so the reviewer sees the out-of-module write.

## Traceability notes

- `NFR2.9` is a dangling upstream ID from the nfr-requirements stage (its review already flagged it; the intended referent is BR1.3/NFR3.4 fail-closed audit-failure behaviour). That behaviour is implemented in `audit.service.ts`, so the row is marked OK against it.
- `BR1.6` (only real state changes log) is enforced by BookingUnit's call sites: it is handed to `u4-booking` per the story map.
- `NFR2.5` is an accepted residual (no hash chain in this release, security-design Q2=A): N/A with the documented reason.
