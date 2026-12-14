# Scalability Design — u4-booking (BookingUnit)

> **Unit**: u4-booking (U4 BookingUnit, `service`)
> **Upstream**: scalability-requirements.md, performance-requirements.md, security-requirements.md, reliability-requirements.md, observability-requirements.md, tech-stack-decisions.md, functional-spec.md, contract-summary.md
> **Answers**: nfr-design-questions.md (Q3 parallel fan-out, Q4 config-only cache, Q5 pool sizing)

## Scaling Architecture (stateless by design)

- **Stateless request handling**: all per-request state is the validated JWT identity; business-hours/holiday/rate-limit config comes from the in-process TTL cache (Q4). No sessions, no sticky affinity — instances are interchangeable and the unit scales horizontally behind the gateway by adding processes. The deployment topology itself (how many instances, where) is infrastructure-design's concern.
- **No queueing or async fan-out in v1**: booking create/cancel are synchronous transactional operations and the audit write shares the transaction (BR4.1). Queues would break the all-or-nothing invariant; not a scalability gap at pilot volume.

## The Shared Database is the Bottleneck

A single PostgreSQL instance serves all units. This unit's share:

| Resource | Bound | Design note |
|---|---|---|
| Write throughput | exclusion-constraint index on `(room_id, tsrange)` | Keeps inserts cheap; races resolve as 409, not contention |
| Read throughput | confirmed-bookings range query per room | Per-room calls fan out in parallel (Q3) |
| Connections | pool max 10, acquire timeout 5 s (Q5) | Short transactions bounded by the 2 s downstream timeout |

At pilot scale (50 concurrent users, ~5–10 rooms, workshop volume) none of these approach saturation.

## Capacity Targets

| ID | Requirement | Design response |
|----|-------------|-----------------|
| NFR1.3 | 50 concurrent users, no errors, all endpoints authenticated and authorized | Stateless handlers; auth on every request costs one in-process call; pool sized to transaction workload |
| SC-u4.1 | Availability stays ≤ 200 ms p95 with 100 active rooms and their bookings in range | Parallel bounded fan-out (10 at a time) inside the 2 s aggregate budget (Q3); pure kernel math |
| SC-u4.2 | Pagination `pageSize` hard cap 100, clamped with effective size reported; defaults 1/20 | Bounds per-request work regardless of booking-table growth (BR5.1) |

## Data Growth

| ID | Requirement | Design response |
|----|-------------|-----------------|
| NFR4.1 | Booking history retained indefinitely — no purge job in v1 | "Past" and "cancelled" are query views; growth is monotonic but bounded per query by pagination |
| SC-u4.3 | Idempotency keys permanent and unique for the life of the system (BR1.5) | `(idempotency_key)` unique index and audit rows grow monotonically; negligible at pilot volume. The audit table is the first operational concern — the observability dashboard shows row counts |

## Scaling Triggers (observations for later, not v1 work)

- Availability p95 approaching 200 ms at growing room counts → add a covering index `bookings (room_id, tsrange) WHERE status = 'confirmed'` and briefly cache `getRooms()` results.
- Booking-create p95 approaching 500 ms → connection-pool sizing review (Q5 headroom: 10 → 25) before any architectural change.

These are recorded for the operations phase; no pre-emptive work is planned for the pilot.

## Concurrency Correctness Under Load

- Concurrent double-booking attempts on the same room/slot resolve deterministically: exactly one succeeds, the others receive HTTP 409 with suggestions (BR1.3; the DB exclusion constraint is the backstop behind the kernel check). This is a correctness-under-concurrency requirement, not a throughput one.
- Transaction duration is bounded by the 2 s `RoomServiceV1` timeout, so long transactions cannot hold the exclusion-constraint index under load by design.
