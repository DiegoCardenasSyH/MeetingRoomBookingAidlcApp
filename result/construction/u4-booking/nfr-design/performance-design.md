# Performance Design — u4-booking (BookingUnit)

> **Unit**: u4-booking (U4 BookingUnit, `service`)
> **Upstream**: performance-requirements.md, security-requirements.md, scalability-requirements.md, reliability-requirements.md, observability-requirements.md, tech-stack-decisions.md, functional-spec.md, contract-summary.md
> **Answers**: nfr-design-questions.md (Q1 delegate validation, Q2 gateway rate-limit headers, Q3 parallel fan-out, Q4 config-only cache, Q5 pool sizing, Q6 `/metrics`)

## Performance Targets (from performance-requirements.md)

| ID | Target | Design response |
|----|--------|-----------------|
| NFR1.1 | Availability p95 < 200 ms with 100 rooms | Config cache keeps business-hours/holiday reads off the DB (Q4); per-room booking fan-out runs in parallel with bounded concurrency (Q3); availability math is a pure in-process kernel call |
| NFR1.2 | Booking create p95 < 500 ms | Critical path is the single DB transaction (insert + audit); every other step is cached, indexed, or in-process |
| NFR1.3 | 50 concurrent users without errors | Stateless request handling; connection pool sized to the transaction workload (Q5) |

## Caching Architecture (Q4: config only)

- **What is cached**: `BusinessHoursConfig`, the `Holiday` calendar, and the `RateLimitConfig` values — one in-process TTL cache with a **60 s TTL**, invalidated explicitly on every admin config write (`PUT /config/business-hours`, holiday CRUD, rate-limit update). No distributed cache: the unit is a single in-process deployable and the config is one small object.
- **What is never cached**: room data and confirmed bookings. A deactivated room or a fresh booking must be reflected immediately in availability and overlap checks; staleness here could make the service answer a booking attempt that should have been rejected. Room data is always fetched fresh via `RoomServiceV1` (Contracts 1–2).
- **Pattern**: cache-aside (lazy load on first read, populate, serve until TTL or explicit invalidation). No negative caching.

```
read config:  cache hit  -> serve                       (no DB hit, warm path)
              cache miss -> read DB -> populate -> serve
admin write:  write DB -> invalidate cache entry        (next read repopulates)
```

**Latency effect (NFR1.1)**: the availability hot path touches the DB only for room/booking data via RoomUnit; config reads are pure memory after the first request per instance.

## Availability Query Fan-Out (Q3)

`GET /rooms/availability` issues one `RoomServiceV1.getBookings` call **per active room** (Contract 2 shape). Design:

- Calls are issued **in parallel** with **bounded concurrency of 10** at a time (a small worker pool over the room list; 100 rooms = 10 waves).
- **Aggregate budget**: the whole fan-out must complete within the **2 s** call timeout budget from reliability-requirements.md (REL-u4.3). A fan-out that exceeds the budget fails the request as a 503-class upstream timeout — it is never partially answered; availability answers are never fabricated from partial results.
- Expected per-call cost is milliseconds at pilot scale (100 rooms × small booking sets), so the aggregate budget has large headroom; the bound exists so a pathological RoomUnit slowdown degrades to a clean 503, not a hung request.

```
getRooms() -> for each batch of <=10 rooms:
                Promise.all(batch.map(getBookings))
              joined under a 2 s aggregate deadline
```

## Latency Budgets (carried from performance-requirements.md)

**POST /bookings** (NFR1.2, 500 ms p95):

| Step | Budget | Design note |
|------|--------|-------------|
| Token validation | Contract 1 hard timeout 5 s; expected < 50 ms | In-process `AuthServiceV1.validateToken` (Q1) |
| Request validation | negligible | In-process boundary checks (SEC-u4.3) |
| Idempotency-key lookup | 1 indexed read | Unique index on `(idempotency_key)` |
| `RoomServiceV1.getBookings` | ≤ 2 s timeout; expected < 50 ms | In-process call raced against the timeout |
| `SchedulingKernelV1.checkOverlap` | negligible | Pure function (Contract 3) |
| Booking insert + audit | dominates; one transaction set | Exclusion-constraint index keeps the insert cheap |

**GET /rooms/availability** (NFR1.1, 200 ms p95 with 100 rooms):

| Step | Budget | Design note |
|------|--------|-------------|
| Token validation | ≤ 5 s hard timeout | Q1 delegation |
| Config read | ~0 (cache hit) | 60 s TTL cache (Q4) |
| Fan-out getBookings | aggregate ≤ 2 s | Parallel, bounded 10 (Q3) |
| `computeAvailability` | negligible | Pure kernel function |

## Resource Pooling (Q5: DB connection pool)

- **Pool max 10**, **connection acquisition timeout 5 s**.
- Rationale: booking transactions are short — bounded by the 2 s downstream timeout, and the exclusion-constraint index on `(room_id, tsrange)` keeps inserts cheap — so 50 concurrent users rarely hold 50 simultaneous transactions. Pool max 10 avoids wasting DB connections shared with the other units on the single PostgreSQL instance.
- Exhaustion behaviour: a request that cannot get a connection within 5 s fails with a 503-class error (surfaced, never swallowed — construction guardrails). This is the deliberate pressure valve; no unbounded queue.
- The pool is created once per process at startup (fatal at startup on failure — a misconfigured pool is fatal, not per-request recoverable).

## Async Patterns

- **No queues, no async fan-out in v1**: create/cancel are synchronous transactional operations and the audit write shares the booking's transaction (BR4.1). Queueing would break the all-or-nothing invariant (reliability-requirements.md).
- The only async orchestration is the availability fan-out above, which is read-only.

## Pagination (SC-u4.2)

- `pageSize` defaults to 20, **hard cap 100**; larger values are clamped and the response reports the effective size. `page`/`pageSize` validated at the boundary (`page` ≥ 1). This bounds per-request work regardless of booking-table growth and protects NFR1.3 from a pathological client.

## What is deliberately absent

- **No latency histograms** (observability baseline chose counters + logs, Q2): the p95 targets above remain design targets verified functionally in the pilot, not dashboard-visible metrics.
- **No CDN, no HTTP caching layers**: the API is authenticated JSON on every endpoint; there is no anonymous cacheable surface.
- **No query-result caching for bookings**: correctness (immediate visibility of new/cancelled bookings) outweighs read latency at pilot scale.
