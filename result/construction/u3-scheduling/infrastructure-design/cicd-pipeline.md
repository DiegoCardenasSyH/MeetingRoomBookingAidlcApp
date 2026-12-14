# CI/CD Pipeline — u3-scheduling (SchedulingUnit)

> **Unit**: u3-scheduling (SchedulingUnit, `library` kind)
> **Source**: Infrastructure Design stage, ARTIFACT-ONLY mode. Derived from the answered questions file (`infrastructure-design-questions.md`), the unit's NFR design (`security-design.md`, `logical-components.md`), the functional spec (`functional-spec.md`), `contract-summary.md` (Contract 3), and the component catalogue (`components.md`). For a `library` unit, only the CI/CD pipeline and traceability artifacts apply: U3 deploys nothing, so there is no infrastructure specification and no runtime monitoring design for this Unit.

## Sources

- [desc] Initial description: Build u3-scheduling for workshop-facilitar-la-re, from what the lead approved
- [scope] Workflow-selected scope: workshop
- [Q1] U3 keeps its own CI workflow, scoped to the `scheduling/` path, inside the source repo; the monolith pipeline depends on it via required checks.
- [Q2] PR gates: lint + type-check + full unit-test suite with the 80% coverage floor + the < 5 ms timing assertion; no security-scan gate.
- [Q3] CI stamps a `v1.x.y` tag on merge to `main` (conventional commits); nothing is published.
- [Q4] Rollback = git revert of the offending merge, re-running the same gates.
- [Q5] No secrets and no deploy targets; the only environment dependency is the CI runner/toolchain prerequisites.

## Pipeline Position of U3 in the Teams Across Repos Flow

The source repository (meeting-room-booking-app) is an independent Git repo from this AI-DLC workspace. U3 ships as source inside the monolith build owned by U4's Code Generation plan (tech-stack TS4); it is never published as a package. Its pipeline is therefore a **test-and-protect workflow**, not a deployment pipeline:

- The kernel's own workflow guards U3's sources on every change to them (Q1).
- The monolith's PR pipeline treats U3's workflow as a **required check**, so a PR touching `scheduling/` cannot merge until the kernel gates pass (Q1).
- Staging deployment on merge to `main` is the monolith's pipeline concern (U4); U3 rides along as source with no deploy step of its own (project rule: staging on merge, production manual approval).

## Workflow Ownership (Q1)

| Facet | Choice |
|-------|--------|
| Workflow | One U3-owned CI workflow in the source repo, triggered on changes under the `scheduling/` path (PRs and pushes to `main` touching that path) |
| Relationship to monolith pipeline | Configured as a required status check on PRs that touch `scheduling/` |
| Rationale | Kernel tests run even when only U3 files change, so the fast, strict domain gates are never skipped or diluted by monolith-wide jobs |

## Stage Gates (Q2)

Every PR touching `scheduling/` runs, in order; all are required to merge:

| # | Stage | What runs | Gate |
|---|-------|-----------|------|
| 1 | Lint | Repo-standard linter over `scheduling/` sources and tests; under 30 seconds | Fail blocks merge |
| 2 | Type-check | TypeScript compiler in no-emit mode; Contract 3 value objects (`Conflict`, `RoomAvailability`, `ValidationResult`) compile-checked | Fail blocks merge |
| 3 | Unit tests (TDD) | Full U3 domain suite, written test-first per the affirmed Testing Posture; happy path + error/edge cases | Fail blocks merge |
| 4 | Coverage floor | Line coverage ≥ 80% over `scheduling/` (affirmed project-wide floor) | Below 80% blocks merge |
| 5 | Timing assertion | Unit-test timing assertion for `checkOverlap` < 5 ms with n = 1,000 caller-filtered bookings (NFR1.2.1, answered NFR-design Q4); O(n) behaviour holds by construction | Budget exceeded blocks merge |

Deliberately absent (per Q2): no SAST/DAST/dependency-audit stage — the kernel has zero runtime dependencies (TS2), performs no I/O, handles no secrets, and constructs no interpolation targets (security-design SD3), so there is nothing for a security scan to examine beyond what lint and type-check already reject.

## Version Stamping on Merge (Q3)

| Facet | Choice |
|-------|--------|
| Trigger | Merge to `main` that touches `scheduling/` |
| Action | CI derives the next `v1.x.y` tag from conventional-commit messages and stamps the merge commit |
| Publishing | None — the tag is the audit marker only; U4 keeps consuming source (TS4) |
| Rationale | Contract 3 makes consumers pin `SchedulingKernelV1`; the tag gives that pin a reproducible commit to name without introducing a package-release process the workshop does not need |

## Rollback Procedure (Q4)

1. Revert the offending merge commit on `main` (a normal PR — the project forbids direct pushes to `main`).
2. The revert re-runs the identical stage gates (lint, type-check, tests, coverage, timing).
3. U4 consumes source at the fixed commit; there is no artifact to roll back and no deploy step to undo.
4. The revert's `v1.x.y` tag (stamped by the same CI rule) marks the restored version.

This is the whole rollback story for a build-time-linked library: the monolith's own deployment rollback (U4's concern) covers the running service.

## Secrets & Environment Dependencies (Q5)

| Facet | Choice |
|-------|--------|
| Secrets | None. U3's stages need no credentials — no deploy target, no database, no registry (security-design SD6; tech-stack TS2) |
| Environments / deploy targets | None for U3; staging/production environments belong to the monolith's pipeline |
| Runner/toolchain prerequisites | The repo's standard CI runner with the monolith's pinned Node.js and TypeScript versions and the package-manager cache — recorded here as U3's only environment dependency (Q5 B) |

## Assumptions & Open Questions

None.
