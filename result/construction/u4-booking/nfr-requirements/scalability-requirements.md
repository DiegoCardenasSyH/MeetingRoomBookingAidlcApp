# Scalability Requirements — u4-booking (BookingUnit)

> **Unit**: u4-booking (U4 BookingUnit, `service`)
> **Upstream**: functional-spec.md, requirements.md (NFR1.3, ASM1), contract-summary.md (Contract 2)
> **Answers**: nfr-requirements-questions.md (Q4 pagination cap)

## Load Projections (pilot)

| Dimension | Pilot | Design headroom |
|-----------|-------|-----------------|
| Rooms | ~5–10 (ASM1) | targets certified to 100 rooms (NFR1.1) |
| Concurrent users | 50 without errors (NFR1.3) | stateless request handling; scale by adding instances |
| Bookings | workshop volume | paginated reads capped at 100/page (Q4) |

## Scaling Strategy

- **Stateless service**: all per-request state is the validated JWT identity; business-hours/holiday config is served from a TTL cache. No sticky sessions are needed, so the unit scales horizontally behind the gateway (the deployment topology itself is an infrastructure-design concern).
- **Database is the shared bottleneck**: a single PostgreSQL instance serves all units (components.md). Booking write throughput is bounded by the exclusion-constraint index on `(room_id, tsrange)`; read throughput by the confirmed-bookings range query per room. At pilot scale both are far from saturation.
- **No queueing or async fan-out in v1**: booking create/cancel are synchronous, transactional operations (BR4.1 requires the audit in the same transaction); introducing queues would break that invariant. Not a scalability gap at pilot volume.

## Capacity Planning

| ID | Requirement | Source |
|----|-------------|--------|
| NFR1.3 | 50 concurrent users with no errors, while every endpoint stays authenticated and authorized. | NFR1.3 |
| SC-u4.1 | Availability query stays within its 200 ms p95 target with 100 active rooms and their bookings in the queried range. | NFR1.1 |
| SC-u4.2 | Pagination: `pageSize` hard cap 100, larger values clamped with the effective size reported (Q4); `page`/`pageSize` defaults 1/20 (BR5.1). This bounds per-request work regardless of booking-table growth. | Q4, BR5.1 |

## Data Growth

| ID | Requirement | Source |
|----|-------------|--------|
| NFR4.1 | Booking history is retained **indefinitely** — no purge job in v1. | NFR4.1 |
| SC-u4.3 | Idempotency keys are permanent and unique for the life of the system (BR1.5); the `(idempotency_key)` unique index and the audit rows grow monotonically. At pilot volume this is negligible; the first operational concern sign would be the audit table, which the observability dashboard should show (row counts on the counters' dashboard). | BR1.5 |

## Scaling Triggers (for later, not v1 work)

- Availability p95 approaching 200 ms at growing room counts → add a covering index on `bookings (room_id, tsrange) WHERE status='confirmed'` and cache `getRooms()` results briefly.
- Booking-create p95 approaching 500 ms → connection-pool sizing review before any architectural change.
- These are observations for the operations phase; no pre-emptive work is planned for the pilot.

## Concurrency Targets

- Concurrent double-booking attempts on the same room/slot must all resolve deterministically: exactly one succeeds, the others receive HTTP 409 with suggestions (BR1.3 exclusion constraint as backstop). This is a correctness-under-concurrency requirement, not a throughput one.
- The booking transaction holds the audit write (Contract 4), so transaction duration is bounded by the 2 s `RoomServiceV1` timeout (Q5) — long transactions that would hold the exclusion-constraint index under load are bounded by design.
