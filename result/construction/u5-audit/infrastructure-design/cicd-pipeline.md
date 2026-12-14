# CI/CD Pipeline — u5-audit (AuditUnit)

> **Unit**: U5 AuditUnit (`service`)
> **Upstream**: infrastructure-specification.md (compose hosting, staging-only), cicd-relevant inputs from nfr-design/*, logical-components.md, functional-spec.md, contract-summary.md (Contracts 4/6/7)
> **Confirmed answers**: infrastructure-design-questions.md Q4/Q7 (no CI platform — local builds only), Q6 (staging only)

## Pipeline Model

No managed CI platform is used (Q4 + Q7 = local builds only). The monolith — and with it the
audit unit — is built, tested, and deployed by local scripts run by a person. The team's
affirmed "CI before merge" and "staging deploys on merge to `main`" practices are deliberately
relaxed for this workshop by the confirmed answers; what replaces them is this script, which
runs every gate the pipeline would have run, in order, before anything is deployed.

## Build & Deploy Stages (ordered)

| # | Stage | What runs | Pass condition |
|---|-------|-----------|----------------|
| 1 | Lint | ESLint + Prettier check over the monolith (the audit module is one of its paths) | Zero errors — a lint failure stops the sequence before any build |
| 2 | Test | The monolith's test suite, including u5-audit's unit tests (WF4 scenario, NFR measurement instrumentation) | All tests green |
| 3 | Build | `docker compose build` — one monolith image | Image builds cleanly |
| 4 | Deploy staging | `docker compose up -d` on the staging host (or its operator-run equivalent), then a health check: the monolith's `/audit` responds, the log stack receives `audit_write`/`audit_query` lines | Health metrics present |
| 5 | Verify | Run the deployment smoke check: create → cancel → admin cancel → GET /audit as admin (the WF4 scenario), and as an employee expect 403 | WF4 passes end to end |

## Deployment Strategy

- **Staging only** (Q6): every deployment targets the single staging environment on the single
  host. There is no production environment and no promotion flow.
- **Rolling restart via compose**: the deploy stage replaces the monolith container; PostgreSQL
  and the log stack containers stay up. Downtime is the seconds the monolith container restarts.
- **No blue/green or canary**: one host, one replica — health probes and multi-replica are
  handled manually per the confirmed Q1 answer.

## Rollback Procedure

Rollback is documented for every deployment (operation-phase guardrail):

1. `docker compose up -d --no-deps --build monolith` re-run from the previous commit (the
   operator checks out `main` at the last known-good commit).
2. The PostgreSQL data volume is **never** rolled back — audit rows are append-only and
   immutable (BR1.4), and the schema of this unit changes only additively (new index or table
   objects, never destructive migrations). A deploy that fails mid-migration leaves the volume
   untouched because migrations run inside the monolith's startup only after the lint/test gates.
3. Smoke-check after rollback: the same stage-5 verification as a forward deploy.

Smoke test / health check defined above (stage 4–5) verifies deployment success.

## Secrets Management in CI/CD

- Secrets (database credentials, JWT signing keys) live in plain `.env` files per environment,
  managed outside the repo (Q5). The deploy script sources the staging `.env` before the
  compose up; no secret is in the repo, the image, or the compose file.
- No rotation is automated in this release: the operator updates the `.env` and redeploys when
  a credential changes.
- The audit unit adds no secret of its own — it inherits the monolith's environment.

## Relationship to Team Practices

The confirmed answers intentionally relax three affirmed practices for this workshop piece:
no CI platform (so the linter runs in this script's stage 1 instead of a CI job), and no
production environment (so no production approval gate exists to configure). The never-push-
directly-to-`main` rule is untouched: work still merges via Pull Request; only the machine
that runs the gates changed.

## Traceability

- Contracts 4/6/7 are exercised by the stage-5 smoke checks (admin query 200, employee 403).
- The pipeline has no audit-specific stage: the unit ships inside the monolith image and its
  gates are the monolith's lint/test/build gates.