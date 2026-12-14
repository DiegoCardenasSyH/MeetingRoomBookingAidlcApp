# Reliability Requirements — u4-booking (BookingUnit)

> **Unit**: u4-booking (U4 BookingUnit, `service`)
> **Upstream**: functional-spec.md, rules.md, requirements.md (NFR3, NFR4), contract-summary.md (Contracts 1, 2, 4)
> **Answers**: nfr-requirements-questions.md (Q1 availability stance, Q5 RoomUnit timeout)

## Availability

| ID | Requirement | Source |
|----|-------------|--------|
| REL-u4.1 | **Best-effort availability for the workshop pilot**: no formal SLO is committed (Q1). Uptime is measured (see observability-requirements.md) but no target is contractual. | Q1 |
| REL-u4.2 | A `/health` endpoint ships from day one so any future SLO work and the staging environment's restart automation have a probe to use. | Q2 |

Rationale: the org-level Operation guardrails quantify SLOs where they exist; the person explicitly chose best-effort for the pilot (Q1). The measurement (uptime metric) is still shipped so a target can be adopted later without new plumbing.

## Fault Tolerance

| ID | Requirement | Source |
|----|-------------|--------|
| NFR3.1 | Zero data loss on system restart: all booking, config, and (via AuditUnit) audit state is persisted in PostgreSQL; nothing durable lives only in process memory. | NFR3.1 |
| NFR3.2 | Overlap prevention is enforced at the storage layer by the DB exclusion constraint on `(room_id, tsrange)` for confirmed bookings — a crash or race between the logic check and the insert cannot produce a double-booking. | NFR3.2, BR1.3 |
| REL-u4.3 | A `RoomServiceV1` call that times out (2 s, per Q5) fails the in-flight booking with a 503-class error and rolls back cleanly: no booking row, no audit row, no partial state. No retries inside the booking transaction. | Q5, BR4.1 |
| REL-u4.4 | An audit write failure rolls back the booking operation — booking and audit are all-or-nothing in one transaction (Contract 4, BR4.1). | NFR2.4, BR4.1 |
| REL-u4.5 | Auth token-validation failure (timeout/error from AuthServiceV1, 5 s contract timeout) fails the request closed with HTTP 401/503-class — the unit never falls back to an unauthenticated path. | Contract 1, NFR2.1 |

## Error Semantics

- Every failure mode maps to the RFC 7807 table in functional-spec.md (401/403/400/409/404, 503-class for downstream timeouts). Errors are surfaced, never swallowed (Construction guardrails).
- Recoverable vs fatal: a downstream timeout or transient DB error is surfaced to the caller (retry is the client's decision — no server-side retry inside the transaction per Q5); a misconfiguration (invalid business-hours state) is fatal at startup, not per-request.

## Backup / Recovery

| ID | Requirement | Source |
|----|-------------|--------|
| REL-u4.6 | Booking data survives restarts via DB persistence (NFR3.1). Backup/restore of PostgreSQL itself is an infrastructure-design/operations concern for the shared instance, not this unit's code; this unit's obligation is that it holds no durable state outside the DB. | NFR3.1 |

## Graceful Degradation

- There is deliberately **no degraded mode for booking writes**: a booking without its audit entry must never persist (BR4.1), so the write path fails closed.
- Read paths may degrade only in the sense of surfacing a 503-class error when RoomUnit is unreachable; availability answers are never fabricated from stale data (a stale availability answer could cause a user to attempt a booking that then conflicts — the conflict path handles it, but the requirement is to fail the query, not guess).
- Cancelled slots are immediately bookable again (BR2.3): cancellation is a status update, not a deletion, so recovery of a cancelled booking's slot requires no rebuild.

## Data Retention

| ID | Requirement | Source |
|----|-------------|--------|
| NFR4.1 | Booking history retained indefinitely (configurable in a future version). Cancelled bookings are retained with their `cancelled` status and immutable reason — "past" and "cancelled" are query views, never deletions. | NFR4.1, BR2.4 |
