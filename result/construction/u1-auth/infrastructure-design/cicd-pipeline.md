# CI/CD Pipeline — u1-auth (AuthUnit)

> **Stage**: Infrastructure Design (Construction)
> **Unit**: u1-auth (AuthUnit)
> **Derived from**: infrastructure-design-questions answers (Q5: no CI platform — local builds; Q2: staging only) + team practices (GitHub Flow, PRs to main, linter/type-check gates)

---

## Pipeline Model

There is **no CI platform in v1** (Q5). The pipeline is a documented, scripted local workflow that a future CI platform can adopt verbatim — every stage below is runnable as a local command, and the compose topology is the deploy target.

## Build Stages (local, per developer / per release)

| # | Stage | Command (illustrative) | Gate |
|---|-------|------------------------|------|
| 1 | Install | `npm ci` | lockfile must match |
| 2 | Lint | `npm run lint` (eslint + @typescript-eslint) | zero errors blocks merge |
| 3 | Type check | `npm run typecheck` (tsc --noEmit strict) | zero errors blocks merge |
| 4 | Unit tests | `npm run test:unit` (vitest, TDD domain layer) | all pass; 80% line coverage floor (team practice) |
| 5 | Integration tests | `npm run test:integration` (Testcontainers PostgreSQL) | all pass; existing suite stays green |
| 6 | Build image | `docker build -t auth-unit:<git-sha> .` | image builds clean |
| 7 | Smoke test | `docker compose up` + probe `/health/live`, `/health/ready` | readiness passes within 30 s |

## Deployment Strategy

- **Target**: staging VM via docker-compose (Q1/Q2). Deployment = copy image (or build on host) + updated compose/env, then `docker compose up -d`
- **Pattern**: rolling (stop-and-replace) — a single-VM compose stack has no blue/green or canary option; downtime during replacement is seconds and accepted at workshop scale
- **Rollback procedure** (operation-phase guardrail: every deployment documents reversal):
  1. If a DB migration shipped, run the migration tool's down migration **first** (while the current image still runs; the new schema version is backward-compatible with the previous image by migration design — TS1.3 `node-pg-migrate` reversible migrations)
  2. Re-tag/re-point compose to the previous image tag (`git revert` of the compose bump or previous `<git-sha>` tag)
  3. `docker compose up -d` with previous image
  4. Verify `/health/ready` and the Auth overview dashboard
- **Deploy triggers**: **deviation, recorded** — none automated. The team's "staging deploys on merge to main" practice is carried out by a human running `scripts/deploy-staging.sh` after merge (a consequence of Q5: no CI platform); a CI platform would restore the automation literally. Stages 1–7 must pass on the release commit before the script runs

## Environment Promotion

- **v1**: single environment (staging). Promotion = the deploy itself from `main` (GitHub Flow, PRs merge to main; direct pushes to main forbidden per project rules)
- **Production (future)**: when added, promote by re-running the same script with the production env file after human approval (team's manual production gate); topology parity is compose-file-equal, env-file-different

## Secrets Management in the Pipeline

- `.env` files per environment live **only on the VM and developer machines** (Q6); never committed (`.env.example` is the committed template)
- `JWT_SECRETS` rotation (SD1.2): update the env list → redeploy → old secret remains verifiable 7 days → second redeploy retires it; rotation is recorded in the deploy log
- Build stages never need secrets (tests use Testcontainers with ephemeral credentials)

## Artifact Management

- Docker images tagged `<git-sha>` and `latest-staging`, stored in the local Docker registry/cache on the VM (or a shared registry when a second host appears)
- No artifact repository beyond Docker images in v1; npm artifacts are lockfile-pinned by `npm ci`

## When CI Arrives (upgrade path)

Stages 1–7 map 1:1 to GitHub Actions jobs (the option rejected in Q5): lint/typecheck/test on PR, build+smoke on merge, deploy job gated by the production approval environment. Nothing in this design is throwaway.

---

## Traceability

| Decision | Source |
|----------|--------|
| Local script pipeline | Q5 answer |
| Stage gates (lint/type-check/coverage) | team.md practices |
| Staging-only promotion | Q2 answer + GitHub Flow practice |
| Rollback with migration down | TS1.3, operation guardrails |
| Secret handling | Q6 answer, SD1.2 |
