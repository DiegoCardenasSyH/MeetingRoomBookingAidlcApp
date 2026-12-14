# Unit Test Instructions — u3-scheduling (SchedulingUnit)

> Test strategy: Minimal (requirement-driven, ~1 test per requirement, happy-path floor per component) with the project-wide 80% line-coverage floor measured by Build and Test on the full assembled suite. Ordering: test-after, per the Testing Contract.

## Framework setup

- Runner: **vitest** (dev dependency only — the kernel itself keeps zero runtime dependencies per TS2).
- Config: `repos/meeting-room-booking-app/packages/scheduling/vitest.config.ts`, `include` limited to `src/scheduling/**/*.test.ts`, `environment: 'node'`, coverage provider `v8`. La raíz del monorepo (`integration/monorepo`) aporta el runner compartido y `vitest.workspace.ts` recoge la configuración por paquete; el paquete no duplica el runner.

## How to run THIS UNIT's tests

All commands run as written from the AI-DLC workspace root (the monorepo root is `repos/meeting-room-booking-app`):

- Unit tests (fast, no coverage threshold — this is the command every Red/Green-free cycle and the review use):

```bash
npx vitest run --config repos/meeting-room-booking-app/packages/scheduling/vitest.config.ts
```

- Unit tests with coverage numbers for this unit's paths (report only; the project-wide 80% floor is checked by Build and Test on the full suite, so a unit-scoped threshold failure with every test passing is not a failed test):

```bash
npx vitest run --config repos/meeting-room-booking-app/packages/scheduling/vitest.config.ts --coverage --coverage.include 'src/scheduling/**'
```

- Typecheck + build del paquete (scripts del monorepo):

```bash
npx tsc -b repos/meeting-room-booking-app
```

## Expected coverage targets

- Project-wide floor: **80% line coverage**, measured by Build and Test over the full test suite of the assembled project — never lowered to make a step pass.
- This unit's own scoped run should exceed that floor comfortably; the timing assertion (below) is part of the suite and must pass.

## Test scope (≈15 tests)

| Layer / function | Tests | Covers |
|------------------|-------|--------|
| `types.ts` envelope | ok/err construction, reason-code set membership | answered Q2, security-design SD2 |
| `validateBusinessHours` | happy path; INVALID_RANGE (inverted + zero duration); PAST_START; DURATION_OUT_OF_BOUNDS; OUTSIDE_HOURS; boundary pair 17:59–18:00 valid / 18:00–18:01 invalid; DST spring-forward span | BR3.1, BR3.2, BR3.10–BR3.12, security-design SD5, answered Q3 |
| `checkOverlap` + `filterBookingsForWindow` | happy path no-overlap; overlap returns `Conflict`; adjacent (end == start) allowed; malformed inputs → `Result.err(MALFORMED_INPUT)`, never thrown; decade-spanning / overflow extremes rejected; timing < 5 ms @ n = 1,000 | BR3.3–BR3.5, FR3.5, FR3.6, NFR1.2.1, security-design SD1/SD4, answered Q4/Q5 |
| `computeAvailability` | all rooms free; unavailable room with `conflictingBooking` + ≤ 3 nearest alternatives nearest-first; invalid range propagates `Result.err` | BR3.6, BR3.7, FR4.1, FR4.2, answered Q6 |

## Mocking/stubbing guidance

None needed — the kernel is pure (BR3.8). Tests construct plain object literals for `Booking` and `BusinessHoursConfig`; no mocks, no stubs, no fixtures.

## Test data management

Test data is inline per test: UTC `Date` instants at minute precision, a default `BusinessHoursConfig` (Mon–Fri 08:00–18:00, `America/New_York` for the DST test), and generated booking arrays for the timing test (1,000 synthetic bookings around the probe window).

## Timing assertion note

The < 5 ms assertion measures a single `checkOverlap` call with 1,000 caller-filtered bookings using `performance.now()` around the call, with the array pre-built outside the timed region. A CI-noise margin is deliberately NOT added: the budget is the requirement (NFR1.2.1, answered Q4); a noisy-runner flake is surfaced, not absorbed.
