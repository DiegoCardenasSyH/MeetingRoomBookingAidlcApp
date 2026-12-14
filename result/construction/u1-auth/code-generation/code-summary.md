# Code Summary — u1-auth (AuthUnit)

> Stage: code-generation | Unit: u1-auth | Repo: `repos/meeting-room-booking-app/` (branch `u1-auth`) — integrated into the npm-workspaces monorepo at `apps/api/` (2026-12-14, at the project lead's request)

## Files created/modified

**Tooling & configuration**: root (repo): `eslint.config.js`, `prettier.config.js`, `lefthook.yml`. Workspace `apps/api/`: `package.json` (`@mrbooking/api`), `tsconfig.json` (extends `../../tsconfig.base.json`), `tsconfig.typecheck.json`, `vitest.config.ts`, `vitest.projects.ts` (named projects `unit`/`integration` for vitest 2.1 discovery), `Dockerfile` (multi-stage, node:20-slim, non-root, HEALTHCHECK on /health/live, build context `apps/api`), `.dockerignore`, `.env.example`. Root of repo (the leader's, untouched): `package.json`, `package-lock.json` (single, regenerated), `tsconfig.base.json`, `vitest.workspace.ts`, `.gitignore`, `README.md`. `.gitignore` in `apps/api` was removed (superseded by the leader's root `.gitignore`). `README.md` original untouched (superseded at root by the leader's monorepo README via the merge).

**Source** (`apps/api/src/`): `main.ts`, `app.ts`; `config/schema.ts`, `config/index.ts` (zod-validated config incl. `JWT_SECRETS` list, `LOCKOUT_*`, `BCRYPT_COST`, TTLs); `domain/errors/AuthErrors.ts`; `domain/entities/User.ts`; `domain/contracts/AuthServiceV1.ts` (Contract 1 verbatim); `domain/repositories/UserRepository.ts`, `RefreshTokenRepository.ts`; `domain/services/TokenService.ts`, `CredentialService.ts`, `TokenStore.ts`, `AuthService.ts`, `LruValidationCache.ts`; `adapters/db/pool.ts`, `adapters/db/repositories/PgUserRepository.ts`, `PgRefreshTokenRepository.ts`; `adapters/http/errorHandler.ts` (RFC 7807, generic 401 bodies), `adapters/http/schemas/authSchemas.ts`, `adapters/http/middleware/authMiddleware.ts`, `adapters/http/routes/auth.ts`, `routes/health.ts`, `routes/index.ts`; `adapters/observability/logger.ts` (pino JSON with redaction of password/refreshToken/accessToken/secret), `observability/metrics.ts`, `observability/metricsHooks.ts`; `db/migrate.ts` (idempotent runner); `scripts/generate-jwt-secret.ts`.

**Migrations** (`apps/api/migrations/`): `001_create_users.ts`, `002_create_refresh_tokens.ts`, `003_create_audit_logs.ts`, `index.ts`.

**Tests** (`apps/api/tests/`): `fixtures/users.ts` (bcrypt cost-12 fixtures, cached per run); `integration/helpers/db.ts` (Testcontainers postgres:16); `integration/migrations.test.ts` (4 tests), `integration/repositories.test.ts` (4 tests); `unit/domain/tokenService.test.ts` (6), `unit/domain/authService.test.ts` (5), `unit/api/authApi.test.ts` (8), `unit/helpers/serviceStack.ts`.

## Monorepo integration (requested by the project lead, 2026-12-14)

- Pre-integration work preserved as commit `e7a0608` on `u1-auth`; `origin/integration/monorepo` merged locally (leader's root configs adopted; the unit's own root configs removed, never merged into the leader's). Code relocated by `git mv` — implementations and tests byte-unchanged; relative imports untouched. Integration commit: `ade3b6f`. No push to any branch; `main` and `integration/monorepo` untouched.
- vitest moves ^1 → ^2.1.0 (the leader's root pin): vitest 2.1 needs named projects in a workspace file, so `apps/api/vitest.projects.ts` (`defineWorkspace`) carries them; test logic unchanged, all 27 tests green.
- `apps/api/tsconfig.json` extends `../../tsconfig.base.json` with no `rootDir: "src"` (src and migrations compile together, matching the `dist/src/main.js` paths that `start`/`migrate` and the Dockerfile CMD expect).
- `dotenv` kept as a runtime dependency of `@mrbooking/api` (`src/main.ts` imports `dotenv/config`); eslint/prettier/lefthook tooling declared as `@mrbooking/api` devDependencies (npm hoists them, making the leader's root `lint: eslint .` work without touching the leader's root package.json).
- Flags for the lead (not changed here, per the no-global-configs restriction): (a) leader's root `.gitignore` `.env.*` pattern would ignore `.env.example` for new files (the tracked one is unaffected); (b) leader's root `tsc -b` typecheck has no solution tsconfig at the root; (c) root scripts lack `format`/`format:check` for the moved `lefthook.yml`; (d) Dockerfile builds from `apps/api` context so the root lockfile is outside it (no `npm ci`) — root-context build would enable it.
- `npm audit` after integration: 22 vulnerabilities (13 moderate, 6 high, 3 critical) in transitive/dev dependencies; left as-is, flagged for the gate.

## Key implementation decisions

- **Lockout (SR4.1/SD2.2)**: one atomic `UPDATE users SET failed_login_attempts = failed_login_attempts + 1 ... RETURNING`, lockout window evaluated on the DB clock (`now() + make_interval`), so concurrent failures cannot race.
- **Refresh lookup (UC3)**: bcrypt hashes are salted, so a hash-keyed `findUnconsumedByHash` lookup is impossible; implemented as `findActiveByUserId` + `bcrypt.compare` per candidate in `TokenStore` (matches the plan's UC3 semantics).
- **`jti` (randomUUID) on refresh tokens**: without it, two tokens signed in the same second are byte-identical, breaking rotation and the `token_hash` uniqueness model. JWT claim only — no schema change beyond the plan.
- **BR1.5/BR1.6 by construction**: `REVOKED_TOKEN` is never produced (no revocation list); no concurrent-session limit exists. Both asserted in tests.
- **Error mapping (NFR2.5)**: all auth failures map to the same generic 401 body; domain errors surface as RFC 7807 ProblemDetails.
- **ESLint ^9 + typescript-eslint ^8** (flat config, which `eslint.config.js` implies) instead of the tech-stack draft's eslint ^8; the plan pinned no ESLint version.
- **`@testcontainers/postgresql`** added as a dev dependency (the concrete module for the plan's "Testcontainers PostgreSQL").

## Test coverage summary

| Command | Outcome |
|---|---|
| `npm --prefix repos/meeting-room-booking-app/apps/api run test:integration` | 8/8 passed (migrations 4, repositories 4; Docker was available) |
| `npm --prefix repos/meeting-room-booking-app/apps/api run test:unit` | 19/19 passed (6 TokenService + 5 AuthService + 8 API inject) |
| `npm --prefix repos/meeting-room-booking-app/apps/api run lint` / `typecheck` / `build` | all pass (a benign Node warning about the leader's root ESM `eslint.config.js`) |
| `npm run test:coverage` (separate command) | exits non-zero **only** on the 80% line threshold — 78.97% with all 27 tests passing; recorded per the unit-test instructions as not-a-failed-test; threshold untouched |

Delivered 27 tests total (the plan's summary line said 14; the plan's own itemized Step 8/Step 10 behaviors exceed that count — every itemized behavior is covered, plus the two contract assertions BR1.5/BR1.6 made explicit).

## Tests written but not executed in this stage

None. All written tests were executed locally (Docker was available for Testcontainers; no CI platform exists — Q5 — so nothing was deferred to CI).

## Deviations from the plan

- Test count: 27 delivered vs the plan Summary's "14 tests" line — the plan's own itemized test behaviors (Step 8: 9 items, Step 10: 8 items) sum higher; nothing itemized was dropped.
- Test-only `/probe` route added under the auth middleware in tests (via `unit/helpers/serviceStack.ts`) to exercise middleware — no extra production endpoint.
- ESLint major version and the concrete Testcontainers package as noted above.
- Monorepo integration (Steps 13–18): vitest ^1 → ^2.1.0 (leader's root pin) with a `vitest.projects.ts` workspace file (vitest 2.1 project discovery); `dotenv` kept as a runtime dependency; eslint/prettier/lefthook tooling hoisted via `@mrbooking/api` devDependencies; Dockerfile context moved to `apps/api` (root lockfile outside it — no `npm ci`); root-level `dist/`/`coverage/` from the pre-integration layout remain on disk, git-ignored and untracked.

## Flags for the person / later stages

- Unit-assembled coverage is 78.97% vs the 80% project floor (untested bootstrap code: `main.ts`, `pool.ts`, `migrate.ts`, `config/`, plus error-handler branches). Build and Test judges the floor on the full assembled suite — this may need addressing there.
- `npm audit` reports 22 vulnerabilities (13 moderate, 6 high, 3 critical) in transitive dependencies — left as-is; flagged for security review.
- Local dev Node is v22; the runtime image is `node:20-slim` per the infrastructure spec.
