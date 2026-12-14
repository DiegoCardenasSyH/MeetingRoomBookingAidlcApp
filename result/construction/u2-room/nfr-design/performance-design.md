# Performance Design — u2-room (RoomUnit)

> **Unit**: u2-room (RoomUnit, `service`) — Room catalog management
> **Inputs**: `nfr-requirements/performance-requirements.md` (NFR1.4.1–NFR1.4.4, NFR1.1–NFR1.3), `nfr-requirements/tech-stack-decisions.md` (D-1), `functional-design/functional-spec.md` (WF2.1–WF2.6), `inception/contract-design/contract-summary.md` (Contracts 2, 5), `nfr-design-questions.md` (Q1, Q2)
> **Decision context**: u2-room is simple CRUD on a small table (≤10 active rooms) inside the single `apps/api` monolith. Most performance behaviour is inherited from the shared middleware and the shared database; this design records what the unit adds and what it deliberately does not.

---

## Performance budgets (NFR1.4)

| Budget | Target | Design mechanism |
|--------|--------|------------------|
| NFR1.4.1 — `GET /rooms` | p95 < 100ms | Single filtered, ordered, paginated query on a small table; `status = 'active'` partial scan (BR2.5) + `LIMIT`/`OFFSET` from clamped pagination (NFR2.11.2). No join, no cache. |
| NFR1.4.2 — `GET /rooms/{roomId}` | p95 < 100ms | Primary-key lookup with `status = 'active'` predicate (BR2.5/BR2.8). O(1) index seek. |
| NFR1.4.3 — Admin writes | p95 < 200ms | One transaction per write carrying validation + BR2.3 uniqueness check + (for deactivation) the BR2.4 blocking-bookings read. Three statements against small tables fit the 200ms budget with headroom. |
| NFR1.4.4 — `RoomServiceV1.getRooms()` / `getBookings()` | in-process p95 < 20ms | Direct parameterized queries against the shared tables (Contract 2); no HTTP hop. `getBookings` relies on the shared `bookings` index on `room_id` + time range (owned by u4-booking's schema work, FR3.5). |

**Shared budget context**: NFR1.1 (availability query < 200ms) and NFR1.2 (booking creation < 500ms) are owned by u4-booking; this unit contributes only the `getBookings` read they consume, covered by NFR1.4.4. NFR1.3 (50 concurrent users without errors) applies to the room endpoints as-is.

## Optimization strategy

- **No caching layer** (NFR1.5.2, scalability-requirements): the active-room set is ≤10 rows; a filtered index scan is already inside budget. Caching would add invalidation risk (room writes must be visible immediately to `getRooms()` consumers) for no measurable gain. Recorded revisit trigger: catalog beyond ~1000 active rooms or a p95 breach of NFR1.4.
- **Connection pooling**: inherited from the monolith's shared database pool (same setup as u1-auth, D-1). u2-room adds no pool of its own; it uses the shared pool so the pool's sizing is a monolith-level concern, not a per-module one.
- **Async I/O**: all room handlers use the runtime's non-blocking database driver (async/await on the shared pool); no thread-per-request blocking pattern. `validateToken` is an in-process synchronous call (see security-design.md) whose cost is dominated by JWT signature verification — microseconds, not a budget line.
- **Bounded pagination** (NFR2.11.2): `page` ≥ 1 with fallback to defaults, `pageSize` clamped to 100. A page beyond the last returns an empty `rooms` array with the correct `total` — no unbounded scans, no error path.
- **Write-path contention** (NFR1.5.5): the BR2.3 active-name uniqueness check runs inside the write transaction backed by the partial unique index on active names; a concurrent duplicate insert loses at the database (HTTP 409). No application-level locking, no retry loop.

## Verification (per Q1 answer A — manual verification, aligned with ASM5)

The scripted load check named in `nfr-requirements/performance-requirements.md` (§ Benchmarks) is **superseded by this decision**: verification of NFR1.4.1–NFR1.4.3 is manual at pilot scale, exercising the endpoints with the four pilot success criteria (ASM5) — the same stance as the upstream availability and observability requirements. NFR1.4.4 (in-process budgets) is verified by unit/integration tests that time the `getRooms()` and `getBookings()` calls; this stays automated because it needs no load rig. The supersession is recorded here and in `nfr-requirements/performance-requirements.md` wording via this design; observability-design.md's alert thresholds remain in place as runtime guards independent of the verification method.

## Traceability

| ID | Design response |
|----|-----------------|
| NFR1.4.1 | Filtered/paginated single query, no cache; manual pilot-scale verification |
| NFR1.4.2 | Primary-key + status predicate lookup |
| NFR1.4.3 | Single write transaction; DB-enforced uniqueness; manual pilot-scale verification |
| NFR1.4.4 | In-process parameterized queries on shared tables + shared bookings index |
| NFR1.1 / NFR1.2 | Supported via NFR1.4.4 (`getBookings` read) |
| NFR1.3 | Endpoints carry no extra per-request work beyond token validation; pilot load verified manually per ASM5 |
