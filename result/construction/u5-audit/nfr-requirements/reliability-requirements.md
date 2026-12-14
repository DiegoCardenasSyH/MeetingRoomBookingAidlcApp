# Reliability Requirements — u5-audit (AuditUnit)

> **Unit**: U5 AuditUnit (`service`)
> **Upstream**: requirements.md (NFR3, NFR4.1), contract-summary.md (Contract 4), functional-spec.md, rules.md
> **Confirmed answers**: nfr-requirements-questions.md Q3 (A)

## Consistency & Durability

| ID | Requirement |
|----|-------------|
| NFR3.1 | Strong consistency with the booking operation: the audit row commits in the same database transaction as the booking row — together or not at all (BR1.1–BR1.3, Contract 4). Eventual consistency is not acceptable for the audit write. |
| NFR3.2 | Zero data loss on restart (NFR3.1-inception): committed audit rows live in the shared PostgreSQL database; there is no in-memory buffer, queue, or cache that could lose an entry on restart. |
| NFR3.3 | Append-only durability (NFR3.2-inception adapted): committed rows are terminal (functional-spec.md AuditLog lifecycle); no update, delete, or archive path can corrupt or lose history (BR1.4, BR1.8). |

## Failure Behaviour

| ID | Requirement |
|----|-------------|
| NFR3.4 | Audit insert failure → the booking transaction rolls back and the operation fails to its caller (BR1.3, NFR2.4-inception). The failure is surfaced as the booking operation's error — silent partial commits are forbidden. |
| NFR3.5 | Fail-closed is the only mode: because a missing audit entry is a correctness violation (not a nice-to-have), there is **no** degraded mode, fallback, or buffered retry that commits a booking without its audit row. |

## Availability

- The audit unit has no separate SLO: it inherits the monolith's availability (operation-phase guardrail: at least one health metric and one error-rate metric per service — the observability-requirements.md set covers this unit).
- GET /audit unavailability affects admins only; the insert path unavailability is booking-affecting by design and is the monitored signal (NFR4.1 of observability-requirements.md).

## Recovery

| Scenario | Behaviour |
|----------|-----------|
| Monolith crash before commit | Transaction aborts; neither booking nor audit row exists; client retries the operation (idempotency key still applies, BR1.6) |
| Monolith crash after commit | Both rows persisted; nothing to recover |
| Database unavailability | Booking operations fail (including their audit inserts); recovery resumes normal operation when the database returns — no audit backlog to drain because the write is transactional |

## Backup & Recovery

- Audit rows are ordinary committed rows in the shared database: they are covered by the database's standard backup/point-in-time recovery. No separate backup scheme is defined for this unit in this release.
- Disaster recovery targets are the monolith's targets (infrastructure-design owns them); the audit unit adds none.

## Traceability

NFR3.1–NFR3.5 above realize inception NFR3 for this Unit. NFR3.2-inception (DB unique constraint for overlap prevention) belongs to U4's booking table; this Unit enforces the audit-side of storage-level integrity via the role privilege revocation (security-requirements.md NFR2.4).
