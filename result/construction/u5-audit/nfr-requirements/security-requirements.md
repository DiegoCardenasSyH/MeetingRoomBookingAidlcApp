# Security Requirements — u5-audit (AuditUnit)

> **Unit**: U5 AuditUnit (`service`)
> **Upstream**: requirements.md (NFR2), contract-summary.md (Contracts 4/6/7), functional-spec.md, rules.md
> **Confirmed answers**: nfr-requirements-questions.md Q2 (A), Q4 (A)

## Authentication

| ID | Requirement |
|----|-------------|
| NFR2.1 | Every GET /audit request must present a valid JWT; the token is validated through the shared `AuthServiceV1.validateToken` contract (Contract 6). Invalid or expired tokens → HTTP 401 RFC 7807 problem detail. |

## Authorization

| ID | Requirement |
|----|-------------|
| NFR2.2 | The audit log is readable by admins only (BR1.5, FR6.3, AC5.3.3, NFR2.2-inception). An authenticated token with `role = employee` → HTTP 403 Forbidden problem detail. There are no read scopes below admin. |
| NFR2.3 | The audit write path (`AuditServiceV1.logEvent`, Contract 4) is called only by BookingUnit inside the booking transaction; it is an internal in-process call and is never exposed over HTTP. |

## Data Protection

| ID | Requirement |
|----|-------------|
| NFR2.4 | Audit rows are immutable at the database level: the application's DB role holds INSERT and SELECT privileges on the audit table only — no UPDATE, no DELETE (BR1.4). Corrections are forward-only new rows. |
| NFR2.5 | Tamper evidence beyond role revocation is **not required for this release** (Q2=A): DB-role revocation is the accepted control for the workshop scope. A privileged actor with direct DB access modifying rows out of band is a known, accepted residual risk; revisit if audit integrity becomes a compliance obligation. |
| NFR2.6 | The audit module retains entries indefinitely (BR1.8, NFR4.1-inception): no purge, archive, or deletion path exists, so there is no data-retention deletion to protect. |

## Input Handling & Error Surface

| ID | Requirement |
|----|-------------|
| NFR2.7 | All query parameters are validated and parameterized: `action` must be `BookingCreated` or `BookingCancelled`, paging must be numeric — invalid values → HTTP 400 (BR2.1/BR2.2, NFR2.6-inception: parameterized queries/ORM only, no SQL concatenation). |
| NFR2.8 | No stack traces are exposed to clients (NFR2.5-inception): all error responses are RFC 7807 problem details with generic `detail` text; internal error detail goes to logs only. |

## Compliance Considerations

- The audit trail exists to answer "who did what to which room, when" for create/cancel events (FR6.1–FR6.2); with indefinite retention (BR1.8) it supports later internal review.
- No personal-data deletion path is defined in this release (BR1.8); if a right-to-erasure obligation appears, it must be reconciled against audit immutability — flagged as an open compliance question for the future, not a requirement now.

## Threat Notes

- **Threat**: booking without an audit row (silent partial commit). **Control**: same-transaction insert with rollback on audit failure (BR1.3, NFR2.9 below).
- **Threat**: application rewriting history. **Control**: DB role revocation (NFR2.4).
- **Threat (accepted)**: privileged out-of-band DB modification. **Accepted** by Q2=A; no hash chain in this release.
- **Threat**: employee reading the log. **Control**: admin-only authorization (NFR2.2).

## Traceability

NFR2.1–NFR2.9 above realize inception NFR2 for this Unit; NFR2.3-inception (rate limiting on booking endpoints) is owned by U4's endpoints — GET /audit is not a booking endpoint and is admin-only, so rate limiting is not applied to it in this release.
