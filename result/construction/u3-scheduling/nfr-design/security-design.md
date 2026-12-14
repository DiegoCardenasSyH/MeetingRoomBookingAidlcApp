# Security Design — u3-scheduling (SchedulingUnit)

> **Unit**: u3-scheduling (SchedulingUnit, `library` kind)
> **Source**: NFR Design stage, ARTIFACT-ONLY mode. Derived from the answered questions file (`nfr-design-questions.md`), the unit's security requirements (`security-requirements.md`), tech stack decisions (`tech-stack-decisions.md`), the functional spec (`functional-spec.md`), and `contract-summary.md` (Contract 3: SchedulingKernelV1).

## Sources

- [desc] Initial description: Build u3-scheduling for workshop-facilitar-la-re, from what the lead approved
- [scope] Workflow-selected scope: workshop
- [Q1] Single-module kernel: the three public functions stay in one file — the security boundary is the module's public export surface, nothing else.
- [Q2] One generic `Result<T, KernelError>` envelope around every return value, uniform across all 3 functions; malformed input is a `KernelError` reason, never a thrown exception.
- [Q3] Business-hours evaluation on UTC instants, converting the configured window to UTC per calendar day via the config's IANA timezone.

## Security Posture of a Pure Library

SchedulingKernel is a zero-runtime-dependency TypeScript library linked at build time into the monolith (tech-stack-decisions TS1/TS2, Contract 3). It has no network surface, no persistence, no secrets, and no identity. Its entire security-relevant surface is:

1. **Input boundary** — malformed, null, extreme, or hostile values passed by the caller (U4). Owned by NFR2.7.1 and NFR2.0.1.
2. **Output payload safety** — error and conflict metadata that U4 forwards toward API responses and audit records. Owned by NFR2.5.1 and NFR2.4.1.

Everything else in the inception NFR set (NFR2.1 API auth, NFR2.2 authorization, NFR2.3 rate limiting, NFR2.6 parameterized queries, HTTP security headers) has no target in U3 and is recorded as N/A in `security-requirements.md`; the design below does not re-open any of those decisions.

## Design Decisions

| ID | Decision | Traces to | Rationale |
|----|----------|-----------|-----------|
| SD1 | **Boundary validation as the kernel's first act.** Every exported function validates its parameters before any computation: reject `null`/`undefined` arguments, non-`Date` time values, non-string identifiers, bookings with missing/`null` required fields, and non-object `BusinessHoursConfig`. A failed check returns `Result.err` with a deterministic `KernelError` reason — never a thrown exception. | NFR2.7.1, [Q2] | With zero dependencies (TS2) there is no validation library; the kernel owns its checks. Q2's generic `Result<T, KernelError>` envelope gives all 3 functions one uniform failure shape, so U4 handles every rejection the same way. |
| SD2 | **Closed reason-code set.** `KernelError` is a discriminated union of fixed reason codes: `MALFORMED_INPUT` (boundary violations), `INVALID_RANGE` (end <= start, zero duration), `OUTSIDE_HOURS`, `PAST_START`, `DURATION_OUT_OF_BOUNDS`. No free-form strings, no embedded exception text. | NFR2.5.1, [Q2] | Deterministic codes keep every error payload client-safe by construction: there is nowhere for stack traces, paths, or environment detail to leak (functional-spec error states map 1:1 onto these codes). |
| SD3 | **Injection-free computation.** Inputs are only ever compared as numeric instants (epoch milliseconds, minute precision) or matched by string equality of identifiers. No input is ever interpolated into SQL, shell, HTML, or executed strings; the kernel contains no such construction at all. | NFR2.0.1, NFR2.6.1 | Restates the pure-function contract (BR3.8) as a verifiable property: with no I/O and no string assembly from inputs, injection classes are structurally absent, not merely filtered. |
| SD4 | **Overflow-guarded arithmetic.** All duration and range arithmetic is computed with explicit guards: durations are derived from UTC epoch differences and checked against configurable `Number.MAX_SAFE_INTEGER`-safe bounds before use; extreme years and decade-spanning ranges (Q12b, Q12f of the requirements stage) are rejected deterministically as `MALFORMED_INPUT` rather than wrapped. | NFR2.7.1, [Q3] | A wrap-around duration could silently mask an overlap (the threat the security requirements flag); guarding keeps the overlap decision sound under numeric extremes. |
| SD5 | **DST-safe business-hours interpretation.** Business-hours windows are interpreted on UTC instants: the `BusinessHoursConfig` window (HH:MM, IANA timezone) is converted to UTC per calendar day using the standard ECMAScript `Intl` timezone mapping; a range spanning a transition is evaluated against the correct window on each side. Offsets are never applied to stored instants. | [Q3], NFR3.1.1 | A transition must never widen or shrink an evaluated window undetected (threat note in security-requirements); UTC-instant evaluation plus explicit DST tests is the deterministic resolution the person chose. |
| SD6 | **No auth, no audit, no side effects in the kernel.** U3 imports nothing from AuthUnit, calls no AuditComponent, writes no logs, and holds no module-level mutable state. Overlap and validation metadata are returned as values for U4 to log inside its own transaction. | NFR2.1.1, NFR2.4.1, NFR3.1.1 | Single-responsibility boundary from Contract 3; determinism (NFR3.1.1) follows from statelessness (TS6). |
| SD7 | **Metadata-minimal conflict payloads.** `Conflict` carries exactly the Contract 3 fields (bookingId, roomId, startTime, endTime); `ValidationResult` and the `Result` envelope carry only validity plus a reason code. | NFR2.5.1, NFR2.4.1 | U4 can write a complete audit record (NFR2.4) from these fields alone; nothing caller-internal or environment-specific is included. |
| SD8 | **Single-module export surface.** The kernel is one module (per [Q1]) whose public surface is `SchedulingKernelV1`: the three Contract 3 functions plus the pure `filterBookingsForWindow` helper (per the answered Q5, exported as a 4th public function). Internal helpers are not exported. | [Q1], [Q5] | The security boundary and the public API surface coincide; a single file keeps the attack surface auditable at a glance, and the exported filtering helper (pure, validated the same way) removes the risk of U4 reimplementing caller-side filtering incorrectly. |

## Encryption Design

Not applicable: the kernel performs no I/O, holds no secrets, and persists nothing. Data at rest and in transit is U4's and the infrastructure's concern; U3 touches only in-memory parameters (security-requirements: "Scope and Applicability").

## Security Headers

Not applicable — no HTTP surface in U3 (NFR2.7 applies to U4's endpoints).

## Compliance Controls

- **Auditability**: every overlap/validation decision returns machine-readable metadata sufficient for U4's audit record within the booking transaction (NFR2.4.1, Contract 4).
- **Determinism**: identical inputs always produce identical outputs — audit records reconstructed from the same inputs are reproducible (NFR3.1.1).
- **Defense in depth for double-booking**: `checkOverlap` is the application-level first line of defense; the PostgreSQL exclusion constraint in U4 is the backstop. U3 neither relies on nor emulates the constraint (NFR3.2.1, BR3.5).

## Security-Related Test Expectations

Per the affirmed testing posture (TDD for the domain layer, test-first), these are written before implementation, at minimum:

1. Happy path: valid, future, in-hours booking against an empty list returns a valid result.
2. Malformed input: `null` room id, non-`Date` times, bookings with missing fields — each returns `Result.err` with `MALFORMED_INPUT`, never a thrown exception (SD1).
3. Overflow/extremes: decade-spanning ranges and overflow-prone durations are rejected deterministically (SD4).
4. DST: a range spanning a spring-forward transition is checked against the correct window on each side (SD5).
5. Payload safety: every `KernelError` reason is a member of the closed code set; no payload field carries free-form internal text (SD2, SD7).

## Assumptions & Open Questions

None.
