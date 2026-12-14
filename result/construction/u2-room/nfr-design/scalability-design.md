# Scalability Design — u2-room (RoomUnit)

> **Unit**: u2-room (RoomUnit, `service`) — Room catalog management
> **Consumes**: `nfr-requirements/scalability-requirements.md` (NFR1.5–NFR1.5.6), `nfr-requirements/tech-stack-decisions.md` (D-1), `functional-design/functional-spec.md` (WF2.1, WF2.6), `nfr-design-questions.md` (Q3 context)
> **Stance**: u2-room is a module inside the single `apps/api` monolith. Scaling is the monolith's concern; this design records why the unit needs no scaling mechanism of its own and where its growth limits sit.

---

## Load profile (NFR1.5)

Pilot scale: ≤10 active rooms (ASM1), 50 concurrent users (NFR1.3). Reads are dominated by `GET /rooms` page fetches from the booking UI; writes are rare admin operations (a handful per week). The room endpoints sustain this load at NFR1.4 latencies with no errors — ASM5, verified manually per the Q1 decision (performance-design.md).

## Scaling architecture (NFR1.5.1)

- **Horizontal process scaling only**: u2-room is stateless inside the monolith; scaling means adding `apps/api` processes behind the existing load balancer, exactly as for every other module. No unit-specific scaling mechanism, no per-unit auto-scaling rule.
- **Statelessness**: no in-process state beyond the shared database connection pool; any room read can be served by any process. `RoomServiceV1` in-process calls (WF2.6) live in the same process as their callers, so they scale with the process, not against it.

## Capacity and growth (NFR1.5.3, NFR1.5.4)

- Room rows persist indefinitely (soft-delete model, WF2.5 — no row is ever removed, see reliability-design.md NFR4.2). Deactivated rows are excluded by the `status = 'active'` filter (BR2.5), so list-query cost stays flat regardless of how many historical rows accumulate.
- `getBookings(roomId, start, end)` cost grows with **booking volume**, not room volume; it relies on the shared `bookings` index on `room_id` + time range established by FR3.5's constraint work (owned by u4-booking's table, consumed here). No room-side index work is required.
- No caching layer (NFR1.5.2): recorded revisit triggers are catalog growth beyond ~1000 active rooms or a p95 breach of NFR1.4.

## Concurrency (NFR1.5.5, NFR1.5.6)

- **Write contention resolved at the database**: concurrent duplicate-name inserts lose at the partial unique index on active names inside the write transaction (loser gets HTTP 409 per BR2.3). The BR2.4 blocking-bookings check runs in the same transaction. No application-level locking, no retry storms.
- **Bounded per-request work**: pagination clamps (`page` ≥ 1, `pageSize` ≤ 100) keep per-request cost flat regardless of user count; a page beyond the last returns an empty list, not a scan.

## Growth beyond pilot (non-goal for v1)

Growth beyond ~1000 active rooms, multi-site catalogs, or read spikes beyond 50 concurrent users are out of scope for v1 (CON1, ASM5). The revisit trigger is recorded at NFR1.5.2; the monolith's shared deployment is the vehicle for any future scaling decision.
