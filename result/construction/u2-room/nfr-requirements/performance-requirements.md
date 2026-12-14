# Performance Requirements — u2-room (RoomUnit)

> **Unit**: u2-room (RoomUnit, `service`) — Room catalog management
> **Sources**: `functional-spec.md` (WF2.1–WF2.6), `rules.md` (BR2.1–BR2.9), `requirements.md` (NFR1), `contract-summary.md` (Contract 2, 5), `nfr-requirements-questions.md` (Q1, Q2, Q4)
> **Measurement window**: same as the inception targets (p95 over the pilot load, 50 concurrent users; ASM5 pilot scale)

---

## Requirements

### NFR1.4 — Room endpoint latency (derived from NFR1, Q1)

- **NFR1.4.1**: `GET /rooms` (paginated list, WF2.1) returns p95 < 100ms at pilot scale (≤10 active rooms, 50 concurrent users, ≤100 pageSize).
- **NFR1.4.2**: `GET /rooms/{roomId}` (WF2.2) returns p95 < 100ms at pilot scale.
- **NFR1.4.3**: Admin writes (`POST /rooms`, `PUT /rooms/{roomId}`, `DELETE /rooms/{roomId}` — WF2.3–WF2.5, including the BR2.3 active-name uniqueness check and the BR2.4 blocking-bookings check) complete p95 < 200ms at pilot scale.
- **NFR1.4.4**: `RoomServiceV1.getRooms()` and `getBookings(roomId, start, end)` (WF2.6, Contract 2) complete in-process p95 < 20ms; they are direct queries against the shared tables, not HTTP calls.

### Inherited budgets

- **NFR1.1** (availability query p95 < 200ms for 100 rooms) is owned by u4-booking; u2-room contributes only the `getBookings` read it consumes — covered by NFR1.4.4.
- **NFR1.2** (booking creation p95 < 500ms including overlap check) is owned by u4-booking; the overlap check reads via `getBookings`, so NFR1.4.4 is its supporting budget here.
- **NFR1.3** (50 concurrent users without errors) applies to room endpoints as-is: the room endpoints serve the same pilot load without errors.

### Resource constraints

- Room queries filter `status = active` (BR2.5) and order by name with pagination; the table is small (pilot ≤10 rooms), so no additional indexes beyond the primary key and the partial unique index on active names (per BR2.3) are required.
- Pagination is bounded: `pageSize` is clamped to 100 (Q2), so a single response never returns more than 100 rows regardless of the requested value; a page beyond the last returns an empty `rooms` array with the correct `total`, not an error.

### Benchmarks

- Verification at pilot scale: a scripted load check exercising `GET /rooms`, `GET /rooms/{id}`, and one write path each with 50 concurrent users confirms NFR1.4.1–NFR1.4.3; NFR1.4.4 is covered by unit/integration tests timing the in-process calls.

---

## Traceability

| ID | Source | Covered by |
|----|--------|-----------|
| NFR1.4.1–NFR1.4.3 | Q1 (room-derived target) | room endpoints WF2.1–WF2.5 |
| NFR1.4.4 | Contract 2 (RoomServiceV1), WF2.6 | in-process queries |
| NFR1.3 | requirements.md | applied to room endpoints |
