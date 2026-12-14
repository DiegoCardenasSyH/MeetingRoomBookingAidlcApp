# Security Requirements — u3-scheduling (SchedulingUnit)

> **Unit**: u3-scheduling (SchedulingUnit, `library` kind)
> **Source**: NFR Requirements stage, ARTIFACT-ONLY mode. Derived from the answered questions file (`nfr-requirements-questions.md`), functional design (spec + rules), `requirements.md` (NFR1.x–NFR4.x), and `contract-summary.md` (Contract 3: SchedulingKernelV1).

## Sources

- [desc] Initial description: Build u3-scheduling for workshop-facilitar-la-re, from what the lead approved
- [scope] Workflow-selected scope: workshop
- [assumption] u3-scheduling is a pure, dependency-free scheduling library consumed at build time by BookingUnit (U4); it performs no I/O, holds no persistent entities, and exposes no network surface (functional-spec Overview, BR3.8, Contract 3).
- [Q4] U4 (BookingUnit) handles all authentication; U3 receives already-validated inputs.
- [Q5] NFR2.6 (parameterized queries / ORM only) is N/A for U3: U3 makes no database queries; it applies to U4's persistence layer only.
- [Q9] U3 returns overlap/validation metadata for U4 to log; U3 makes no calls to AuditComponent itself.
- [Q12] NFR edge cases confirmed for U3: (a) very large booking lists, (b) extreme time ranges, (c) DST and offset transitions, (d) past dates and start == end ranges, (e) null/malformed inputs, (f) integer overflow in duration calculations.

## Scope and Applicability

SchedulingKernel is a pure library linked at build time into the monolith (Contract 3). It has:

- No network endpoints, so NFR2.1 (API authentication) and NFR2.3 (rate limiting) have no direct target in U3.
- No database access, so NFR2.6 has no direct target in U3.
- No secrets, credentials, or configuration of its own; business hours configuration arrives as a parameter (`BusinessHoursConfig`).

Its attack surface is therefore limited to **malformed or hostile input passed by the calling unit** and **incorrect output metadata** that U4 relies on for conflict responses and audit records. The requirements below harden exactly that surface.

## Requirements

Every requirement inherits its inception NFR ID and appends a sub-number, per the stage's traceability convention.

| ID | Inherited from | Requirement | Rationale / source |
|----|----------------|-------------|--------------------|
| NFR2.1.1 | NFR2.1 | SchedulingKernel SHALL implement no authentication or authorization logic of its own. It SHALL treat all inputs as already validated by the caller (U4) per the pure-function contract (BR3.8, Contract 3), and SHALL NOT import, call, or depend on AuthUnit at any layer. | Q4: "U4 handles all auth; U3 receives already-validated inputs". Keeping auth out of U3 preserves the single-responsibility boundary set in Contract 3. |
| NFR2.6.1 | NFR2.6 | N/A — SchedulingKernel SHALL perform no database queries and SHALL contain no SQL, ORM, or persistence code of any kind. NFR2.6 (parameterized queries / ORM only) applies to U4's persistence layer, not to U3. | Q5: "N/A — U3 makes no DB queries; NFR2.6 applies to U4 only". |
| NFR2.4.1 | NFR2.4 | SchedulingKernel SHALL return structured, machine-readable overlap and validation metadata (`Conflict`, `ValidationResult` with deterministic `reason` codes) sufficient for U4 to write a complete NFR2.4 audit record. U3 SHALL NOT call AuditComponent, write logs, or perform any side-effecting observability action itself. | Q9: "U3 should return overlap/validation metadata for U4 to log". Audit logging stays in U4 within the same transaction (Contract 4). |
| NFR2.5.1 | NFR2.5 | All error results returned by SchedulingKernel SHALL carry deterministic reason codes only (`INVALID_RANGE`, `OUTSIDE_HOURS`, duration/past-booking violations). They SHALL NOT include stack traces, internal state dumps, file paths, or environment details. | Aligned with NFR2.5 (no stack traces exposed to clients): U4 forwards U3's error payloads toward API responses, so U3's errors must already be client-safe. |
| NFR2.7.1 | NFR2.7 (by analogy at the library boundary) | SchedulingKernel SHALL validate and sanitize every input at its boundary before computation: reject `null`/`undefined`/malformed values, non-Date time values, and bookings with missing fields, returning a deterministic error result rather than an unhandled exception. | Construction guardrail "validate and sanitize all inputs at system boundaries"; Q12(e): "null/malformed inputs → result in a deterministic error rather than an unhandled exception". |
| NFR2.0.1 | Q12(e), BR3.8 | SchedulingKernel SHALL be free of injection-relevant behaviour: it SHALL NOT construct SQL, shell commands, HTML, or interpolated strings from any input parameter. Inputs are only ever compared numerically as instants or matched by identifier equality. | Defense-in-depth restatement of the pure-function contract for the one surface U3 owns. |

## Threat Considerations

- **Hostile or malformed caller input** (Q12e, Q12f): the only untrusted data reaching U3. Mitigated by NFR2.7.1 boundary validation and NFR2.0.1.
- **Numeric extremes**: extreme years, decade-spanning durations, and integer overflow in duration calculations (Q12a, Q12b, Q12f) are rejected or constrained deterministically rather than producing wrap-around comparisons that could mask an overlap.
- **Timezone/DST confusion** (Q12c): all comparisons occur on UTC-normalized instants (BR3.4); DST transitions in the organization's timezone are tested explicitly so a transition can never widen or shrink an evaluated business-hours window undetected.
- **Metadata leakage** (NFR2.5.1): conflict details returned to U4 are limited to the fields of `Conflict` defined in Contract 3 (bookingId, roomId, startTime, endTime) — no caller-internal data.

## Reliability Constraints Carried by a Pure Library

The unit kind (`library`) produces no separate reliability artifact; the reliability obligations that do reach U3 are recorded here so they stay traceable.

| ID | Inherited from | Requirement | Rationale / source |
|----|----------------|-------------|--------------------|
| NFR3.1.1 | NFR3.1 | SchedulingKernel SHALL be deterministic: identical inputs always produce identical outputs, with no dependence on wall-clock time, global state, or iteration order of `existingBookings` beyond the deterministic overlap rule. | Q7: "U3 must be deterministic (same inputs → same outputs) for reliability" — the library's contribution to NFR3.1 (zero data loss / dependable behaviour) is predictable, reproducible decisions. |
| NFR3.2.1 | NFR3.2 | SchedulingKernel's `checkOverlap` SHALL act as the **first line of defense** against double-booking at the application level, with the database exclusion constraint on (room_id, tsrange) as the backstop. U3 SHALL NOT rely on the DB constraint alone, and SHALL NOT attempt to duplicate or emulate the constraint itself. | Q8: "U3 is first line of defense; DB constraint is backstop" (BR3.5, Contract 3). |

## Security-Related Test Expectations

Per the team's affirmed testing posture (TDD for the domain layer), the security requirements above are covered by domain tests written first, including at minimum:

1. Happy path: a valid, future, in-hours booking against an empty booking list returns `null` / `valid: true`.
2. Malformed input: `null` room id, non-Date times, and bookings with missing fields return a deterministic error result, never a thrown exception (NFR2.7.1).
3. Boundary/overflow: decade-spanning ranges and overflow-prone duration arithmetic are rejected deterministically (Q12b, Q12f).

## Assumptions & Open Questions

None.

## Position on Inherited NFRs Not Applicable to U3

- NFR2.2 (authorization: owner or admin may cancel) — U4's responsibility; U3 receives no user identity at all.
- NFR2.3 (rate limiting) — endpoint-level; U3 has no runtime invocation path of its own.
- NFR2.7 (HTTP security headers) — HTTP concerns live in U4; NFR2.7.1 above only borrows the boundary-validation spirit.
