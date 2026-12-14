# Code Generation Plan — u1-auth (AuthUnit)

> Stage: code-generation | Unit: u1-auth | Kind: service
> Testing Contract: test-after, implement → test per layer (resolver-rendered, team source); strategy Minimal; workshop scope
> Code location: `repos/meeting-room-booking-app/` (Teams Across Repos: the app repo is independent of this workspace)

## Summary

- Builds: The AuthUnit as a TypeScript/Fastify service — login, token refresh, token validation (AuthServiceV1), account lockout, health/metrics endpoints, per the approved functional, NFR, and infrastructure designs — now integrated into the approved npm-workspaces monorepo at `apps/api/`
- Touches: `repos/meeting-room-booking-app/` — `apps/api/` (src, migrations, tests, scripts, Dockerfile, .env.example, vitest.config.ts, tsconfig.json, package.json), root configs from `integration/monorepo` (package.json, tsconfig.base.json, vitest.workspace.ts, .gitignore, README.md) plus shared `eslint.config.js`/`prettier.config.js` at root; `README.md` repo copy is the leader's monorepo README
- Tests: 27 tests (4 migration/data-model + 4 repository integration via Testcontainers; 19 domain/service + API unit) — Minimal strategy, test-after; 80% line coverage floor is a team rule measured by Build and Test on the full assembled suite

## Traceability (story/requirement → step)

| Upstream | What it asks | Plan step |
|----------|-------------|-----------|
| US1.1 / FR1.2 (Employee login UC1) | POST /auth/login, bcrypt verify, JWT access+refresh issue | Steps 5–8 |
| US1.2 (Admin login UC2) | role=admin tokens, admin claims | Steps 5, 7, 8 |
| US1.3 (Token refresh UC3) | POST /auth/refresh, rotation, consumed mark | Steps 5–8 |
| US1.1/US1.2/US1.3 via UC4 + Contract 1 | validateToken(token) → AuthResult (FR1.1, FR1.4) | Steps 7, 8 |
| FR1.3 | User identity (employee_id, display_name) in user store and token claims | Steps 3–5 |
| BR1.1 | HS256 signing/verification (jose) | Step 7 |
| BR1.2 | Access token 15-min expiry | Step 7 |
| BR1.3 | Refresh rotation, consumed mark, rotated_from chain | Steps 3, 7 |
| BR1.4 | bcrypt cost 12 password/refresh hashing | Steps 5, 7 |
| BR1.5 | No revocation list (validation = signature + exp + iss/aud only) | Step 7 |
| BR1.6 | No concurrent-session limit | Step 7 (by omission) |
| SR4.1 / Q6 lockout | users.failed_login_attempts, users.locked_until, atomic increment, 5 fails/15 min | Steps 3, 5, 7 |
| SD1.2 rotation | JWT_SECRETS list config, overlap window | Steps 1, 7 |
| CD1.1 cache | LRU validation cache (5 min TTL, 1,000 entries) | Step 7 |
| RD1.4 / Q6 probes | /health/live, /health/ready | Step 9 |
| OD1.1/Q5 | prom-client /metrics, pino JSON logs with redaction | Steps 1, 7, 9 |
| Infrastructure spec | Dockerfile for the compose deployment | Step 12 |

## Plan Steps

### Foundation

- [ ] **Step 1 — Project structure & production configuration skeleton.** Create `package.json` (fastify ^4, pg ^8, jose ^5, @node-rs/bcrypt ^1, zod ^3, prom-client ^15, pino ^8 + pino-pretty dev), `tsconfig.json` (strict), `eslint.config.js`, `prettier.config.js`, `.env.example` (JWT_SECRETS, DATABASE_URL, PORT, HOST, LOCKOUT_*, BCRYPT_COST, TTLs, LOG_LEVEL — per tech-stack-decisions config schema), `src/config/schema.ts` (zod-validated config) and `src/config/index.ts`, `src/main.ts`, `src/app.ts` (Fastify skeleton). *(FR7.1 base, TS1.1–1.6, SD1.2)*

### Test runner bootstrap (contract: runner ready before first test)

- [ ] **Step 2 — Bootstrap vitest.** Add `vitest ^1` + `@vitest/coverage-v8`, `vitest.config.ts` (unit + integration projects), npm scripts `test:unit` and `test:integration` scoped to this unit's directories. Record the exact unit-scoped commands in `unit-test-instructions.md`. *(Testing Contract runner step)*

### Data model / database behavior (implement → test)

- [ ] **Step 3 — Migrations.** `migrations/001_create_users.ts`: `users` table — `employee_id` PK (FR1.2 login by employee ID), `email` UNIQUE (UC1 email login), `display_name` (FR1.3), `role` enum employee|admin (UC2), `password_hash` (BR1.4), `failed_login_attempts` INT NOT NULL DEFAULT 0 and `locked_until` TIMESTAMPTZ (SR4.1 lockout, Q3 lockout columns), `created_at`. `migrations/002_create_refresh_tokens.ts`: `refresh_tokens` — `token_hash` PK (BR1.4 bcrypt-hashed refresh tokens), `user_id` FK→users (UC1 step 7), `expires_at` (7-day TTL, SR1.1), `consumed` BOOLEAN (BR1.3 rotation), `rotated_from` (BR1.3 chain), `created_at`. `migrations/003_create_audit_logs.ts`: `audit_logs` — `audit_id` PK, `user_id`, `event_type`, `payload` JSONB, `timestamp` (SR5.1 auth audit events, OB4.2).
- [ ] **Step 4 — Data-model tests (after implementation).** Integration tests against Testcontainers PostgreSQL: migrations apply cleanly, unique email constraint rejects duplicates, FK on refresh_tokens.user_id, column defaults correct. *(Minimal: 1 per data-model behavior — 4 tests)*

### Repository / data access (implement → test)

- [ ] **Step 5 — Repositories.** `src/domain/repositories/UserRepository.ts` (findByEmployeeIdOrEmail, findById, updateLockout with **atomic** `failed_login_attempts = failed_login_attempts + 1` and reset — SD2.2), `RefreshTokenRepository.ts` (insert, findUnconsumedByHash, markConsumed, transactional rotate helper). Parameterized SQL only (SR4.3/NFR2.6). *(FR1.2, UC1 step 2, SD2.2, LC2/LC3)*
- [ ] **Step 6 — Repository tests (after implementation).** Testcontainers integration: findByEmployeeIdOrEmail hit/miss, atomic lockout increment under concurrent increments, markConsumed makes token unfindable, rotation insert+consume in one TX. *(4 tests)*

### Business logic (implement → test)

- [ ] **Step 7 — Services.** `src/domain/services/TokenService.ts` — pure JWT sign/verify with `jose` HS256 (BR1.1), access TTL 15 min (BR1.2), refresh TTL 7 d (SR1.1), `JWT_SECRETS` list: sign with [0], verify against all (SD1.2), iss/aud checked, no revocation list (BR1.5); returns typed INVALID/EXPIRED/MALFORMED (SD1.1). `src/domain/services/CredentialService.ts` — bcrypt verify cost 12 (BR1.4), lockout gate (locked_until check) and counter logic (SR4.1). `src/domain/services/TokenStore.ts` — refresh-token rotation: bcrypt-compare, single-TX consume+insert with rotated_from (BR1.3). `src/domain/services/AuthService.ts` — orchestrates login/refresh/validateToken returning `AuthServiceV1.AuthResult` (Contract 1), in-process LRU validation cache (1,000 entries, TTL 5 min — CD1.1).
- [ ] **Step 8 — Domain tests (after implementation).** Unit tests (no I/O): token sign→verify roundtrip, expired token → EXPIRED_TOKEN, wrong signature → INVALID_TOKEN, garbage → MALFORMED_TOKEN, previous-secret verification during overlap window, rotation consumes old + issues new, reuse of consumed token rejected, lockout after 5 failures blocks login for 15 min, cache hit avoids re-verify path. *(8 tests + assertion that the 2 remaining contract paths (REVOKED never produced, no session limit) hold by construction)*

### API / endpoint (implement → test)

- [ ] **Step 9 — HTTP layer.** `src/adapters/http/routes/auth.ts` — POST /auth/login (Zod body schema, UC1/UC2 responses per contract-summary LoginResponse), POST /auth/refresh (UC3); `src/adapters/http/middleware/authMiddleware.ts` — Bearer extraction → AuthService.validateToken; `src/adapters/http/routes/health.ts` — GET /health/live, GET /health/ready (DB SELECT 1, 1 s timeout — RD1.4); `src/adapters/observability/metrics.ts` — prom-client `/metrics` (OD2.1 catalogue), `logger.ts` — pino JSON with redaction of password/refreshToken/accessToken/secret (SR3.3); error handler mapping domain errors → RFC 7807 ProblemDetails with generic messages (NFR2.5). *(UC1–UC4, RD1.4, OD1.1/OD3.1)*
- [ ] **Step 10 — API tests (after implementation).** Fastify `inject` tests: login happy path 200 with tokens+user, login wrong password 401 generic body, locked account 401, refresh happy path 200 with new pair, refresh consumed token 401, protected route without token 401, /health/ready fails when DB unreachable (mocked pool), /metrics exposes auth_ counters. *(part of the 8 above; counted once)*

### Environment/build/deployment

- [ ] **Step 11 — Environment/build configuration.** `.dockerignore`, multi-stage `Dockerfile` (node:20-slim, non-root user, healthcheck on /health/live) per infrastructure-specification; `lefthook.yml` (pre-commit lint+format+typecheck). *(infrastructure spec deployment facet; TS1.8)*
- [ ] **Step 12 — Documentation & traceability.** Inline TSDoc on service/public interfaces; write `code-summary.md`, `source-manifest.json`, `traceability.json` (engine-generated skeleton, filled). *(stage outputs)*

### Verification hooks

- `npm --prefix repos/meeting-room-booking-app/apps/api run test:unit` and `npm --prefix repos/meeting-room-booking-app/apps/api run test:integration` are the unit-scoped commands (exact paths in `unit-test-instructions.md`); lint/typecheck scripts must pass before the build ends (team practice; they are NOT relaxed to make anything pass)
- 80% line coverage floor (team rule): measured by Build and Test on the full assembled suite — a Unit-scoped run does not judge it; this plan keeps the threshold configured from Step 2 onward

### Monorepo integration (Steps 13–18, requested by the project lead 2026-12-14)

The lead adopted an npm-workspaces monorepo (branch `integration/monorepo`, recorded in the main intent's `unit-of-work.md` § Repository Layout and `bolt-plan.md` § Monorepo integration): service Units live in `apps/api/`, the scheduling library in `packages/scheduling/`, shared root config, single `package-lock.json`. u1-auth rebases onto it; code moves by `git mv` with implementations and tests unchanged. The person approved the adaptation plan in chat before execution.

- [x] **Step 13 — Preserve existing work & merge the integration branch.** Commit the pre-integration AuthUnit implementation on `u1-auth` (no push), then `git merge origin/integration/monorepo`: adopt the leader's root `package.json`, `tsconfig.base.json`, `vitest.workspace.ts`, `.gitignore` and monorepo `README.md`; the unit's own root configs are removed, never merged into the leader's.
- [x] **Step 14 — Relocate the unit by `git mv`.** `src/` → `apps/api/src/`, `migrations/` → `apps/api/migrations/`, `tests/` → `apps/api/tests/`, `scripts/` → `apps/api/scripts/`, `Dockerfile`/`.dockerignore`/`.env.example`/`vitest.config.ts`/`tsconfig*.json` → `apps/api/`; `lefthook.yml`, `eslint.config.js`, `prettier.config.js` to the repo root (the leader's `lint: eslint .` ships no ESLint config; ours moves up rather than duplicating). Relative imports inside the unit are unchanged.
- [x] **Step 15 — Workspace package.** New `apps/api/package.json` (`@mrbooking/api`): existing runtime deps (fastify ^4, pg ^8, jose ^5, @node-rs/bcrypt ^1, zod ^3, prom-client ^15, pino ^8), dev deps `@testcontainers/postgresql` and `@vitest/coverage-v8` (kept out of the leader's root package.json), scripts `build`, `test:unit`, `test:integration`, `lint`, `typecheck`; `apps/api/tsconfig.json` extends `../../tsconfig.base.json`. Install once from the repo root (single lockfile); vitest moves ^1 → ^2.1.0 per the leader's root pin (C1) — tests adjusted only as far as the run demands, logic untouched.
- [x] **Step 16 — Build/deployment adaptation.** Dockerfile build context `apps/api` (paths adjusted, multi-stage/non-root/healthcheck unchanged); root-generated `dist/`, `coverage/`, `node_modules/` stay version-control-excluded per the leader's `.gitignore` (C3: that file's `.env.*` pattern also ignores `.env.example` — flagged to the lead, not changed here).
- [x] **Step 17 — Re-run verification.** `test:unit`, `test:integration`, `lint`, `typecheck`, `build` for apps/api all green with the monorepo layout.
- [x] **Step 18 — Artifact updates.** Regenerate `source-manifest.json` (paths under `apps/api/…`), update `traceability.json` targets, revise `unit-test-instructions.md` commands, record the integration in `code-summary.md`.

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
