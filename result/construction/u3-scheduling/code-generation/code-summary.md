# Code Summary — u3-scheduling (SchedulingUnit)

> **Stage**: Code Generation (Construction) · **Unit**: u3-scheduling · **Repo**: `meeting-room-booking-app` (Teams Across Repos; checked out at `repos/meeting-room-booking-app` in this workspace, branch `u3-scheduling`)

## What was built

The **SchedulingKernel** — a pure TypeScript library, single kernel module (`src/scheduling/kernel.ts`) behind a versioned public entry point (`src/index.ts` exporting `SchedulingKernelV1`), with **zero runtime dependencies** (TS2, Contract 3, BR3.8).

### Public surface (`SchedulingKernelV1`)

| Function | Returns | Contract source |
|----------|---------|-----------------|
| `checkOverlap(roomId, start, end, existingBookings)` | `Result<Conflict \| null>` | Contract 3 + answered Q2 (envelope), Q5 |
| `computeAvailability(roomIds, start, end, existingBookings, config)` | `Result<RoomAvailability[]>` | Contract 3 + answered Q2/Q6 |
| `validateBusinessHours(start, end, config)` | `Result<ValidationResult>` | Contract 3 + answered Q2 |
| `filterBookingsForWindow(roomId, start, end, bookings)` | `Result<Booking[]>` | Answered Q5 — exported 4th public function |

Every return value carries the generic `Result<T, KernelError>` envelope (answered NFR-design Q2); malformed input is always `Result.err`, never a thrown exception (SD1). `KernelError.reason` is limited to the closed set `MALFORMED_INPUT | INVALID_RANGE | OUTSIDE_HOURS | PAST_START | DURATION_OUT_OF_BOUNDS` (SD2).

### Key implementation decisions

- **DST (SD5, answered Q3)**: business-hours windows are converted from the config's `HH:MM` + IANA timezone to UTC **per calendar day** via the platform `Intl` mapping (iterative offset convergence). Offsets are never applied to stored instants.
- **Boundary rule (BR3.12)**: windows are end-exclusive at minute precision — 17:59–18:00 valid, 18:00–18:01 invalid.
- **Midnight/multi-day (BR3.9)**: a range whose local calendar day differs between start and end is rejected `OUTSIDE_HOURS` (the kernel does not support overnight spans).
- **Duration bounds (BR3.10)**: kernel policy constants `MIN_BOOKING_MINUTES = 1`, `MAX_BOOKING_MINUTES = 480`. The Contract 3 `BusinessHoursConfig` carries no duration fields, so no config element was invented; the 1-minute minimum is forced by the mandated BR3.12 boundary pair (a 17:59–18:00 booking must be valid). Sub-minute ranges (positive raw span, zero at minute precision) are `DURATION_OUT_OF_BOUNDS`; raw `end <= start` is `INVALID_RANGE`.
- **Past-start (BR3.11)**: `validateBusinessHours` (and therefore `computeAvailability`) compares the minute-precision start against the evaluation instant (`Date.now()`). The Contract 3 signature has no `now` parameter, so absolute determinism vs. wall clock is bounded by that; everything else is a pure function of the inputs.
- **Overlap (BR3.3/BR3.4/BR3.5)**: end-exclusive, minute-precision, epoch-minute comparison on UTC instants; first conflicting confirmed booking in argument order returned as a `Conflict`; cancelled bookings never conflict.
- **Overflow guards (SD4)**: non-finite dates, epochs beyond ±8.64e15 ms, and ranges spanning > 10 years are rejected deterministically as `MALFORMED_INPUT`.
- **Alternatives (BR3.7, answered Q6)**: interval arithmetic — the room's confirmed bookings are subtracted from the requested day's business-hours window; free intervals that fit the requested duration and do not overlap the request yield candidate slots; up to 3 nearest starts (by distance from the requested start, ties broken by earlier start) are returned nearest-first in `RoomAvailability.alternatives`.
- **`RoomAvailability.alternatives?: TimeSlot[]`**: the optional field carrying the BR3.7 suggestions. Nothing in `entities.md` named it, but the approved plan Step 9 and the unit-test instructions require the alternatives to be returned on the availability result; this is the minimal element the plan asks for (flagged here for the reviewer).

## Purity / payload-safety sweep (Step 11 — BR3.8, NFR2.5.1, NFR3.1.1)

- No module-level mutable state: only `const` declarations of constants; `Intl.DateTimeFormat` is constructed per call (no caches).
- Imports: `kernel.ts` imports only from `./types.js`; all runtime facilities used (`Date`, `Math`, `Number`, `Intl`) are TypeScript/JS stdlib. No runtime dependencies in `package.json`.
- Reason codes only from the closed set (verified by grep over every `err(...)` call site).
- Deterministic ordering: alternatives sorted by `(distance, startMin)`; conflicts by argument order.

## Monorepo adaptation (revisión aprobada 2026-12-14)

The unit was re-homed into the leader's npm-workspaces monorepo (`integration/monorepo`, commit `9afca97`) without regenerating anything — same contracts, types, algorithms, exported functions and 22 tests:

- Preservation commit `ef95b00` (standalone state, branch `u3-scheduling`) and merge `9dd798e` of `origin/integration/monorepo` (root `package.json` conflict resolved in favor of the leader's manifest) preceded this adaptation.
- `git mv` rehome: `src/` → `packages/scheduling/src/`, `vitest.config.ts` → `packages/scheduling/vitest.config.ts` (commits `23de156`, `06e015d`).
- New package identity: `@mrbooking/scheduling` 0.1.0, exports map to `dist/`, **zero runtime dependencies**; only devDependency is `@vitest/coverage-v8` `^2.1.0` (matched to the root's vitest `^2.1.0`; the runner itself comes from the monorepo root — the package does not duplicate it).
- `packages/scheduling/tsconfig.json` extends `../../tsconfig.base.json` (NodeNext, strict) with `composite: true` for project references.
- A minimal solution-style root `tsconfig.json` (`files: []` + reference to `packages/scheduling`) was added: the leader's monorepo shipped no root tsconfig, and the recorded `npx tsc -b repos/meeting-room-booking-app` command requires one to resolve the references (flagged for the reviewer).
- Superseded standalone artifacts removed after their replacements existed: old root `package-lock.json`, `node_modules/`, `dist/`, `coverage/`.
- `npm install` at the monorepo root regenerated the single versioned root `package-lock.json` (committed per the monorepo design) and hoisted `node_modules/`; the workspace-root shim `node_modules/.bin/vitest` resolves the monorepo's vitest through the same relative path.
- `*.tsbuildinfo` added to the repo `.gitignore` (`tsc -b` emits it; must not be versioned).
- `dist/`, `coverage/`, `node_modules/` verified untracked after install.

## Deviations from the plan

- Vitest: el pin independiente `^5.1.2` de la build original quedó sustituido en la revisión monorepo por el runner compartido de la raíz (`^2.1.0`, resuelto en 2.1.9) — decisión aprobada en el plan de adaptación; tooling only, sin impacto runtime.
- Workspace-root resolution shims `node_modules/.bin/vitest` y `node_modules/.bin/tsc` (symlinks al tooling del monorepo) para que los comandos grabados funcionen tal cual desde la raíz del workspace AI-DLC; plomería de tooling, no código fuente.
- Tests written but not executed in this stage: none — all 22 unit tests ran green locally. The project-wide 80% line-coverage floor is measured by Build and Test on the full assembled suite, not here (unit-scoped coverage: 89.78% lines after the adaptation).

## Verification (post-monorepo)

- Unit suite (22 tests, vitest 2.1.9 from the monorepo root): `npx vitest run --config repos/meeting-room-booking-app/packages/scheduling/vitest.config.ts` — **all green**.
- Coverage (unit-scoped, report-only): `--coverage --coverage.include 'src/scheduling/**'` — 89.78% lines (above the 80% project-wide floor; the floor itself is measured by Build and Test on the full assembled suite).
- Typecheck + build: `npx tsc -b` — clean (project references via the solution-style root tsconfig).
- Workspace consumption: `require.resolve('@mrbooking/scheduling')` with the monorepo root on the resolution path resolves through the exports map to `packages/scheduling/dist/index.js`; `SchedulingKernelV1` exposes the 4 public functions.

## Traceability

See `traceability.json` (rule/story → implementation/test mapping) and `source-manifest.json` (every file this stage produced).
