# Team-Level Rules

> This team's affirmed practices and corrections. Loaded after `org.md` as
> strict-additive guidance.
> Populated by the practices-discovery affirmation gate. Edit at the gate,
> not directly.

## Way of Working

**Org default (suggested)**: Trunk-based development. Integration branch = `main`. Feature branches are short-lived (1–3 days), rebased onto `main`, and squash-merged. Hotfixes branch from `main` and merge back via expedited review.

**Team's previously affirmed practice** (team.md): GitHub Flow — feature branches from `main`, merge via PR without mandatory squash, `main` always deployable.

**Affirmed for this project** — **GitHub Flow (main as integration branch)**:

- Feature branches from `main`, merge via pull request
- Long-lived `main` branch serves as the integration branch; all feature work merges into `main`
- `main` is always deployable; hotfixes branch from `main` and merge back to `main`
- **Integration branch**: main

**Rationale**: The team uses GitHub Flow for this workshop project. Feature branches are created from `main` and merged back via Pull Requests. `main` is the integration branch and is always deployable.

---

## Walking Skeleton

**Org default (suggested)**: Scope-dependent. Runs only when the active scope declares `skeleton: on`. In checkpoint-enabled solo work with a non-empty Unit DAG, the first Unit is the smallest working integrated slice. Verified with the intent's recorded, human-authorized Construction Verification Command, then requires the human's skeleton checkpoint approval.

**Affirmed for this project** — **Scope-dependent (org default)**:

- Walking skeleton runs only when the active scope declares `skeleton: on`
- For the `workshop` scope (this work), the skeleton is **off** by default unless the scope definition enables it
- If enabled, the first Unit exercises the full booking flow: room availability → create booking → cancel booking (smallest working integrated slice for meeting-room-booking domain)

**Rationale**: The team affirmed scope-dependent walking skeleton. The `workshop` scope typically has `skeleton: off` for rapid iteration; if the team wants a skeleton checkpoint, they can enable it in scope definition.

---

## Testing Posture

**Org default for `workshop` scope**:
- **Methodology**: test-after
- **Methodology evidence**: implement each applicable testable layer, then write and run that layer's tests
- **Ordering**: implement → test
- **Scope floors**: `poc`, `refactor`, `workshop`, `classic` add no extra new-test floor; existing suite must remain green

**Team's previously affirmed practice** (team.md):
- **Methodology**: TDD for domain layer, test-after for adapters/infrastructure
- **Coverage**: 80% line coverage floor project-wide (additive to selected Test Strategy)
- **Mutation testing**: Not required for workshop scope

**Affirmed for this project** — **TDD for domain layer, test-after for adapters; 80% line coverage project-wide**:

- **Methodology**: TDD (test-first) for domain layer (booking logic, overlap prevention, cancellation rules); test-after for adapters (database, HTTP, external services)
- **Methodology evidence**: Write failing test for domain rule → implement minimal code to pass → refactor; for adapters, implement integration then write contract/integration tests
- **Ordering**: For domain layer: test → implement → refactor. For adapters: implement → test.
- **Coverage**: 80% line coverage minimum project-wide (additive to selected Test Strategy). Existing test suite must remain green on every merge.
- **Mutation testing**: Not required for workshop scope.

**Rationale**: The team affirmed this hybrid posture. The domain layer (overlap prevention, cancellation rules) benefits from TDD for correctness; adapters are integration-heavy and suit test-after. 80% coverage floor ensures quality even for workshop scope.

---

## Guard Policy

<!-- Affirmed by the team. Mode: strict, relaxed, or off. Strict here holds for every intent, whatever one person asks in chat; relaxed or off here applies to every intent whose policy came from its scope, unless project.md or the person sets another; changing this line changes it. A section under the retired Change Control heading, written by an earlier release, is still read. -->

## Deployment

**Org default (suggested)**: Deploy on merge to staging environments. Production deploys gate on a separate manual approval — typically tech lead + product owner sign-off in the CD platform's environment protection.

**Team's previously affirmed practice** (team.md): Staging on merge, production manual approval (org default affirmed).

**Affirmed for this project** — **Staging on merge, production manual approval**:

- Staging deployments trigger automatically on merge to `main` (the integration branch)
- Production deployments require manual approval (tech lead + product owner sign-off) in the CD platform's environment protection
- Team may graduate to continuous deployment to production once test coverage and observability are proven

**Rationale**: Matches team's affirmed practice and org default. Appropriate for a workshop project that will have a staging environment for validation before production. Note: staging deploys on merge to `main` since `main` is the integration branch.

---

## Code Style

**Org default (suggested)**: Defer to project-level configurations. Formatter: Prettier (JS/TS), Black (Python), `gofmt` (Go), or language-default. Linter: ESLint, Ruff, golangci-lint, etc. Run in CI before merge; failure blocks the PR. Naming conventions: language idiomatic.

**Team's previously affirmed practice** (team.md): Defer to Contract Design for tooling; no extra conventions.

**Affirmed for this project** — **Defer to Contract Design for tooling; no extra conventions**:

- Exact formatter/linter choice deferred to Contract Design stage (tech stack not yet decided)
- No team-specific conventions beyond what the linter enforces (e.g., no "prefer named exports", no "async functions return Result<T,E>")
- Linter runs in CI before merge; failure blocks the PR

**Rationale**: Tech stack will be decided in Contract Design / Architecture stages. At that point, the project will configure appropriate tooling (Prettier/ESLint for TypeScript, Black/Ruff for Python, or language defaults). No additional conventions beyond linter.
## Forbidden

<!-- Team-specific forbidden patterns -->

## Mandated

<!-- Team-specific mandates -->

## Corrections

<!-- Self-learning loop appends here. -->
