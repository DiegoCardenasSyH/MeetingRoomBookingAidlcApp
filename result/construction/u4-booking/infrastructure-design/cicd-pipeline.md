# CI/CD Pipeline — u4-booking (BookingUnit)

> **Stage**: Infrastructure Design (Construction)
> **Unit**: u4-booking (U4 BookingUnit, `service`)
> **Derived from**: infrastructure-design-questions.md answers (Q1 shared platform, Q3 explicit migration step) + team practices (GitHub Flow, PRs to `main`, no direct pushes, lint/type-check gates, TDD domain layer with 80% line-coverage floor)
> **Model**: inherited from u1-auth — **no CI platform in v1**; the pipeline is a documented, scripted local workflow a future CI platform can adopt verbatim. u4-booking's code ships inside the shared `apps/api` image, so its pipeline is that pipeline plus the booking migration step.

---

## Pipeline Model

Build stages run before any deploy; deploy is a human-run script after a PR merges to `main` (project rule: never push directly to `main`; GitHub Flow with PR merges). The stages below are runnable as local commands on the release commit.

## Build Stages (local, per release)

| # | Stage | Command (illustrative) | Gate |
|---|-------|------------------------|------|
| 1 | Install | `npm ci` (workspace root) | lockfile must match |
| 2 | Lint | `npm run lint` (eslint + @typescript-eslint, shared root config) | zero errors blocks merge |
| 3 | Type check | `npm run typecheck` (tsc --noEmit strict) | zero errors blocks merge |
| 4 | Unit tests | `npm run test:unit` (vitest; **TDD for the domain layer** — booking rules, overlap prevention, cancellation — and test-after for adapters) | all pass; 80% line-coverage floor (team practice); existing suite stays green |
| 5 | Integration tests | `npm run test:integration` (Testcontainers PostgreSQL; exercises the exclusion constraint and idempotency unique index against real DDL) | all pass; existing suite stays green |
| 6 | Build image | `docker build -t apps-api:<git-sha> .` | image builds clean — booking modules are inside the shared image, not a separate artifact |
| 7 | Smoke test | `docker compose up` locally + probe `/health` (liveness + deep DB check) | health passes; booking endpoints respond 401 unauthenticated (fail-closed probe, NFR2.1) |

## Deployment Strategy

- **Target**: the staging VM's shared docker-compose stack (Q1). Deployment = build/pull the `apps-api` image, bring the stack up with the new image, run the **migration step (Q3)**, verify.
- **Pattern**: rolling (stop-and-replace) — inherited; a single-VM compose stack has no blue/green or canary option; downtime during replacement is seconds and accepted at workshop scale.
- **Deploy sequence** (documented, per release):
  1. PR merged to `main` with stages 1–7 passing on the release commit.
  2. Run `scripts/deploy-staging.sh` on the VM: pull/build the new image, `docker compose up -d` with it.
  3. **Migration step (Q3 answer — explicit, deterministic, before traffic)**: `docker compose exec app npm run migrate` applies pending SQL migration files (the `bookings`/config schema, reversible per the migration design). Migration failure stops the deploy visibly — the operator sees the error, nothing proceeds half-applied.
  4. Verify `/health` (deep check green) and the booking dashboard panels.
- **Deploy trigger**: **deviation, recorded (inherited)** — none automated. The team's "staging deploys on merge to `main`" practice is carried out by a human running `scripts/deploy-staging.sh` after merge (a consequence of the no-CI-platform choice); a CI platform would restore the automation literally.

## Rollback Procedure

(Operation-phase guardrail: every deployment documents reversal.)

1. If a DB migration shipped, run the migration tool's **down migration first** (migrations are reversible by design; the new schema is backward-compatible with the previous image).
2. Re-point compose to the previous image tag (`git revert` of the compose bump, or the previous `<git-sha>` tag).
3. `docker compose up -d` with the previous image.
4. Verify `/health` and the dashboard.

Booking data is never rolled back destructively: bookings, config rows and audit rows survive rollback in PostgreSQL (NFR3.1, NFR4.1 — history retained indefinitely).

## Environment Promotion

- **v1**: single environment (staging). Promotion = the deploy itself from `main` (GitHub Flow; PRs merge to `main`).
- **Production (future)**: promote by re-running the same script with the production env file after the team's manual production approval; topology parity is compose-file-equal, env-file-different (inherited).

## Secrets Management in the Pipeline

- `.env` files per environment live **only on the VM and developer machines**; never committed (`.env.example` is the template). Inherited from u1-auth.
- **This unit adds no new secrets**: booking/config tables use the existing shared DB credentials, and the unit holds no JWT material (token validation is delegated to AuthServiceV1 — the security design's Q1 answer). Rate-limit values are data in PostgreSQL served by the unit, not secrets.
- Build stages never need secrets (tests use Testcontainers with ephemeral credentials).

## Artifact Management

- Docker images tagged `<git-sha>` and `latest-staging` in the VM's local registry/cache — **the shared `apps/api` image**, with booking modules inside; no separate booking artifact exists.
- Migration files are versioned in the unit's source tree; the applied/rolled-back state is the DB's migration history, checked by the deploy script before and after.

## When CI Arrives (upgrade path)

The stages map 1:1 to GitHub Actions jobs: lint/typecheck/test on PR, build + smoke on merge, a deploy job whose migration step (sequence item 3) becomes an explicit pipeline stage, gated by the production approval environment when production exists. The Q3 explicit-migration choice is exactly what a CI platform wants; nothing here is throwaway.

---

## Traceability

| Decision | Source |
|----------|--------|
| Shared-image pipeline, no separate booking artifact | Q1 answer (inherit u1-auth platform) |
| Explicit migration step before traffic, reversible down-migration rollback | Q3 answer; reversible-migration practice |
| Stage gates (lint/type-check/80% coverage/TDD domain) | team.md practices (affirmed testing posture) |
| Human-run staging deploy after PR merge; no direct pushes to `main` | project rules + GitHub Flow practice (inherited deviation) |
| Staging-only promotion; manual production gate when added | Q1 inheritance + team deployment practice |
| Smoke test probes `/health` and fail-closed booking endpoints | reliability design (REL-u4.2), security design (NFR2.1) |

## Upstream Sources

This document consumes: `performance-design` (pool sizing and fan-out need no build-time infra), `security-design` (no new secrets, delegated validation, rate-limit config as data), `scalability-design` (stateless deploy, no replica automation), `reliability-design` (health-verified deploy, data survives rollback), `observability-design` (dashboard verification step, metric emission from the shared image), `logical-components` (single-deployable packaging), `components` (entity ownership → migration scope), `functional-spec` (endpoints and error semantics the smoke test probes), and `contract-summary` (in-process contracts — no cross-service deploy coordination needed).
