# CI/CD Pipeline — u2-room (RoomUnit)

> **Unit**: u2-room (RoomUnit, `service`) — Room catalog management
> **Consumes**: infrastructure-specification.md (inherited platform: no CI platform — local builds; staging-only docker-compose deploy), cicd context from u1-auth's platform decisions, team practices (GitHub Flow, never push directly to `main`, all work merges via Pull Request)
> **Decision basis (Q1 answer A)**: u2-room inherits the platform as-is, and the platform has **no CI platform** — the pipeline below is the local, manual delivery path the team already runs for the monolith. u2-room adds nothing to it except its own tests in the shared suite.

---

## Build stages (run locally, per change)

1. **Lint + type-check** — shared root ESLint and `tsconfig` cover the room module (team `## Code Style`); run before committing. Blocks the change on any violation.
2. **Build** — `npm` workspace build inside the monorepo (`apps/api`); no separate room artifact is produced.
3. **Unit + integration tests** — the shared test suite, now including the room module's tests (NFR1.4.4 timing tests for `getRooms()`/`getBookings()` included); all must pass. Existing suite must remain green (testing posture).

## Deployment strategy (staging only)

| Step | Action | Notes |
|------|--------|-------|
| Merge | Feature branch → Pull Request → `main` (GitHub Flow; direct pushes to `main` are forbidden) | Code review on the PR is the human gate |
| Deploy | Pull `main` on the staging VM; `docker-compose` rebuild/restart of the `apps/api` container | No blue-green/canary applies: single container, staging-only, downtime tolerance is acceptable at workshop scale; the strategy is **recreate** |
| Database changes | Room-table migration (incl. BR2.3 partial unique index) applied with the deploy | Schema changes stay backward-compatible within staging; no separate migration pipeline exists in v1 |
| Smoke test | Manual: exercise the room endpoints (list, detail, one admin write) after deploy | Matches the ASM5 manual verification stance — no automated post-deploy probe in v1 |
| Rollback | Re-deploy the previous `main` revision (git checkout + compose restart); database changes are additive (soft-delete model, no destructive migration) so no data rollback is needed | Room rows are never removed (NFR4.2), so a code rollback never loses room data |

## Environment promotion

- **Staging only in v1** (inherited decision). There is no promotion step; when production is added later, it re-uses the same compose topology at production scale with a manual approval gate before its deploy (team `## Deployment` practice) — that gate does not exist yet.

## Secrets management in CI/CD

- No CI platform means no pipeline-level secret store: runtime secrets (`DATABASE_URL`, JWT secrets) are plain `.env` files per environment on the VM (inherited decision), loaded by docker-compose at container start. They are never committed, never baked into images, and never logged. Rotation is manual at workshop scale; the `.env` file is the single place to update.
- Build-time secrets: none — the room module needs no secrets at build time.
