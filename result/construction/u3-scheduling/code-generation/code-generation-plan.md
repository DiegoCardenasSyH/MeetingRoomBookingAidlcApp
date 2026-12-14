# Code Generation Plan — u3-scheduling (SchedulingUnit)

## Summary

- Builds: the SchedulingKernel pure TypeScript library — single module, 4 public functions (`checkOverlap`, `computeAvailability`, `validateBusinessHours`, `filterBookingsForWindow`), generic `Result<T, KernelError>` envelope, zero runtime dependencies
- Touches: `repos/meeting-room-booking-app/packages/scheduling/` (all sources, package manifest, tsconfig, vitest config), `repos/meeting-room-booking-app/package.json` (root, from `integration/monorepo`), `repos/meeting-room-booking-app/package-lock.json` (root, single lockfile)
- Tests: ~15 unit tests (requirement-driven per the Minimal strategy), all written after their layer's implementation per the Testing Contract (test-after), including a timing assertion for the < 5 ms budget at n = 1,000

## Traceability (story/requirement → step)

| Plan step | Implements |
|-----------|------------|
| Steps 1–2, 12 | Build-time library packaging per Contract 3, TS4 (unit-of-work U3) |
| Steps 3–4 | Value objects `Conflict`, `RoomAvailability`, `ValidationResult`, `BusinessHoursConfig` (entities.md, Contract 3); `Result` envelope per answered NFR-design Q2 |
| Steps 5–6 | BR3.1, BR3.2, BR3.9, BR3.10, BR3.11, BR3.12, FR3.3, FR3.4, DST handling per NFR-design Q3 (security-design SD5) |
| Steps 7–8 | BR3.3, BR3.4, BR3.5, FR3.5, FR3.6, NFR2.7.1 boundary validation (security-design SD1/SD2/SD4), timing budget NFR1.2.1 (answered Q4: < 5 ms @ n = 1,000), caller-filtering helper per answered Q5 |
| Steps 9–10 | BR3.6, BR3.7, FR4.1, FR4.2 — interval-arithmetic alternatives per answered NFR-design Q6 |
| Steps 11–13 | BR3.8 purity (TS2/TS6), NFR2.5.1 payload safety, NFR3.1.1 determinism |

## Implementation Steps (Testing Contract: test-after — implement each layer, then write and run its tests)

- [x] **Step 1**: Project skeleton for the library: `package.json` (name `scheduling`, zero runtime dependencies, TypeScript dev tooling only), `tsconfig.json` (strict mode, declaration output), inside `repos/meeting-room-booking-app/`.
- [x] **Step 2**: Bootstrap the test runner: add `vitest` as a dev dependency and `vitest.config.ts` scoped to `src/scheduling/**/*.test.ts`; record the exact unit-scoped run command in `unit-test-instructions.md`. Runner must be runnable before the first test step.
- [x] **Step 3**: Implement the types module `src/scheduling/types.ts`: `Result<T, KernelError>` envelope with the closed reason set (`MALFORMED_INPUT`, `INVALID_RANGE`, `OUTSIDE_HOURS`, `PAST_START`, `DURATION_OUT_OF_BOUNDS`), and the Contract 3 value objects `Booking`, `Conflict`, `RoomAvailability`, `BusinessHoursConfig`.
- [x] **Step 4**: Write and run the type-module tests: envelope construction (`ok`/`err`), reason-code membership, and malformed-config detection helpers.
- [x] **Step 5**: Implement `validateBusinessHours` in `src/scheduling/kernel.ts` — boundary validation of all parameters first (SD1), UTC-instant evaluation with per-calendar-day conversion of the `BusinessHoursConfig` window via the IANA timezone (SD5), range/past/duration checks (BR3.2, BR3.10, BR3.11), business-hours boundary rule 17:59–18:00 valid / 18:00–18:01 invalid (BR3.1, BR3.12), midnight-crossing rejection (BR3.9).
- [x] **Step 6**: Write and run the `validateBusinessHours` tests: happy path; inverted/zero range; past start; duration bounds; out-of-hours; the 17:59–18:00 / 18:00–18:01 boundary pair; a spring-forward DST span checked on each side.
- [x] **Step 7**: Implement `checkOverlap` and `filterBookingsForWindow` in `src/scheduling/kernel.ts` — boundary validation (SD1), overflow-guarded epoch-millisecond arithmetic at minute precision (SD4), end-exclusive comparison (BR3.3), first conflicting booking returned as `Conflict` (BR3.5); the filter helper is pure and exported (Q5).
- [x] **Step 8**: Write and run the overlap tests: happy path no-overlap; direct overlap returns `Conflict`; adjacent bookings (end == start) allowed; null room id / non-Date times / malformed bookings → `Result.err` with `MALFORMED_INPUT`, never a thrown exception; decade-spanning and overflow-prone ranges rejected deterministically; timing assertion `checkOverlap` < 5 ms with n = 1,000.
- [x] **Step 9**: Implement `computeAvailability` in `src/scheduling/kernel.ts` — per-room overlap check (BR3.6) plus interval-arithmetic alternatives: subtract confirmed bookings from the day's business-hours window, pick up to 3 nearest starts (BR3.7, Q6).
- [x] **Step 10**: Write and run the availability tests: all-free rooms → `available: true`; unavailable room carries `conflictingBooking` and ≤ 3 nearest alternatives, nearest-first; invalid range propagates the `Result.err` envelope.
- [x] **Step 11**: Purity and payload-safety sweep (BR3.8, NFR2.5.1, NFR3.1.1): no module-level mutable state, no imports beyond TypeScript stdlib, reason codes only from the closed set, deterministic ordering of alternatives.
- [x] **Step 12**: Configuration finalization: `package.json` exports map exposing `SchedulingKernelV1`; build script `tsc -p tsconfig.json` (Build and Test runs it).
- [x] **Step 13**: Inline documentation (TSDoc headers per exported function citing Contract 3) and traceability files (`code-summary.md`, `traceability.json`, `source-manifest.json`).
- [x] **Step 14**: Test configuration (carried in Step 2's `vitest.config.ts`; verified here): coverage provider wired for the project-wide 80% line floor that Build and Test measures on the full assembled suite.

## Revision (approved by the person, 2026-12-14): monorepo adaptation

El líder publicó la estructura npm workspaces en `integration/monorepo` (commit `9afca97 monorepo-bootstrap`) y el plan del bolt manda rebasear las units en vuelo con `git mv`, preservando implementación y pruebas. Los pasos 15–22 adaptan la Unit al layout aprobado sin regenerar nada: mismos contratos, tipos, algoritmos, reglas, funciones exportadas y pruebas.

- [x] **Step 15**: Preservation: commit the standalone SchedulingUnit state on branch `u3-scheduling` (`u3-scheduling: SchedulingKernel standalone state (pre-monorepo preservation)`), excluding build artifacts (`node_modules/`, `dist/`, `coverage/`).
- [x] **Step 16**: Merge `origin/integration/monorepo` into `u3-scheduling` (no direct writes to the integration branch, no push; root `package.json` conflict resolved in favor of the leader's monorepo manifest).
- [x] **Step 17**: Rehome the code with `git mv`: `src/` → `packages/scheduling/src/`, `vitest.config.ts` → `packages/scheduling/vitest.config.ts` (the per-package vitest config `vitest.workspace.ts` collects — the leader's pattern, not a duplicate).
- [x] **Step 18**: Adapt the package: `packages/scheduling/package.json` (name `@mrbooking/scheduling`, version 0.1.0, exports map to `dist/`, zero runtime dependencies), `packages/scheduling/tsconfig.json` extending `../../tsconfig.base.json` (NodeNext, strict).
- [x] **Step 19**: Remove superseded standalone configs only after their replacements are in place: the old standalone root `package-lock.json`, old `node_modules/`, `dist/`, `coverage/`.
- [x] **Step 20**: `npm install` at the monorepo root → single root `package-lock.json` (versioned, per the monorepo design) and hoisted `node_modules/`; re-point the AI-DLC workspace root shim `node_modules/.bin/vitest` to the monorepo's vitest.
- [x] **Step 21**: Re-verify: the 22-test suite green, `tsc -b` typecheck + build clean, `@mrbooking/scheduling` consumable through the workspace dependency mechanism and its public exports map (no internal file paths).
- [x] **Step 22**: Update the AI-DLC artifacts affected by the move (`unit-test-instructions.md` run commands, `code-summary.md`, `traceability.json`, `source-manifest.json`, this plan's boxes) through the engine's own record paths.

## Tests (Minimal strategy: 1 verifiable test per requirement, happy-path floor per component)

Unit tests only — the kernel has no integration surface. ~15 tests across Steps 4, 6, 8, 10, covering the happy path and at least two error/edge cases per function (Construction guardrails): malformed input, numeric extremes/DST, and boundary semantics. The < 5 ms @ n = 1,000 timing assertion rides the overlap suite (Step 8).

## Assumptions

- Vitest as the test runner (tech-stack TS5 defers the runner to the monolith's stack choice; vitest is the lightest zero-config TypeScript runner and adds no runtime dependency — tooling only, dev dependency).
- Directory `src/scheduling/` inside `repos/meeting-room-booking-app/` as the library's home; nothing upstream names the folder.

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
