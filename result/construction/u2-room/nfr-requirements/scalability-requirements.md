# Scalability Requirements — u2-room (RoomUnit)

> **Unit**: u2-room (RoomUnit, `service`) — Room catalog management
> **Sources**: `requirements.md` (NFR1.3, ASM1, CON1), `functional-spec.md` (WF2.1, WF2.6), `contract-summary.md` (Contract 2), `nfr-requirements-questions.md` (Q1, Q2)

---

## Load projections

- **Pilot scale (v1)**: ≤10 active rooms (ASM1), 50 concurrent users (NFR1.3), room reads dominated by `GET /rooms` page fetches from the booking UI. Room writes are rare admin operations (a handful per week).
- **NFR1.5** (derived): The room catalog endpoints sustain 50 concurrent users at the NFR1.4 latencies (reads p95 < 100ms, writes p95 < 200ms) with no errors — pilot success criterion ASM5.

## Scaling triggers

- **NFR1.5.1**: Room reads scale with the monolith's shared deployment: u2-room is a module inside the single `apps/api` deployable (Q4, tech-stack-decisions.md), so scaling is horizontal process scaling behind the existing load balancer; no unit-specific scaling mechanism is introduced.
- **NFR1.5.2**: No caching layer for room reads at pilot scale: the table is small (≤10 rows) and the query is a filtered index scan; adding a cache would add invalidation risk for no measurable gain. Revisit only if the room catalog grows beyond ~1000 active rooms or read p95 breaches NFR1.4.

## Capacity planning

- **NFR1.5.3**: Data growth is bounded and slow: rooms change only through admin writes. The `rooms` table carries soft-deactivated rows indefinitely (soft-delete model, WF2.5); at pilot scale this never approaches a capacity limit. Deactivated rows are excluded by the `status = active` filter (BR2.5), so list-query cost stays flat.
- **NFR1.5.4**: The `getBookings(roomId, start, end)` read (WF2.6, Contract 2) reads the shared `bookings` table with a range predicate (`status = confirmed AND end_time > start AND start_time < end`, BR2.9). Its cost grows with booking volume, not room volume; it relies on the shared `bookings` index on `room_id` + time range that FR3.5's constraint work establishes (owned by u4-booking's table, consumed here).

## Concurrency targets

- **NFR1.5.5**: Room writes are low-contention: the BR2.3 active-name uniqueness check and the BR2.4 blocking-bookings check run inside the write transaction; concurrent duplicate-name inserts are resolved by the partial unique index on active names (the loser gets HTTP 409, per BR2.3) — no application-level locking beyond the database.
- **NFR1.5.6**: Pagination (`page`, `pageSize` clamped to 100, Q2) keeps per-request work bounded regardless of user count; page beyond the last returns an empty list (Q2), so no unbounded scans.

## Growth beyond pilot (non-goal for v1)

- Growth beyond ~1000 active rooms, multi-site catalogs, or read-heavy spikes beyond 50 concurrent users are out of scope for v1 (CON1, ASM5); the recorded trigger for revisiting is NFR1.5.2.
