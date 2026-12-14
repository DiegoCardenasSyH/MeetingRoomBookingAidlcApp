# Performance Requirements — u4-booking (BookingUnit)

> **Unit**: u4-booking (U4 BookingUnit, `service`)
> **Upstream**: functional-spec.md, rules.md, requirements.md (NFR1), contract-summary.md (Contracts 1–4)
> **Answers**: nfr-requirements-questions.md (Q4 pagination cap, Q5 RoomUnit timeout budget)

## Performance Targets

| ID | Requirement | Target | Source |
|----|-------------|--------|--------|
| NFR1.1 | Availability query (`GET /rooms/availability`) p95 latency | < 200 ms with 100 rooms (pilot has ~5–10, so headroom) | NFR1.1, BR3.1 |
| NFR1.2 | Booking creation (`POST /bookings`) p95 latency, including overlap check and audit write in the same transaction | < 500 ms | NFR1.2, BR1.3, BR4.1 |
| NFR1.3 | Concurrency | 50 concurrent users without errors | NFR1.3 |

## Latency Budget — POST /bookings

The NFR1.2 budget of 500 ms decomposes as:

| Step | Budget |
|------|--------|
| JWT validation (AuthServiceV1.validateToken) | ≤ 5 s hard timeout (Contract 1); expected well under 50 ms |
| Request-shape validation (room, range, idempotency key) | in-process, negligible |
| Idempotency-key lookup | 1 indexed DB read |
| RoomServiceV1.getBookings (overlap candidates) | ≤ 2 s timeout (Q5); expected < 50 ms in-process |
| SchedulingKernelV1.checkOverlap (pure, in-process) | negligible |
| Booking insert + AuditServiceV1.logEvent — one DB transaction | dominates; single round trip set |

The booking transaction is the critical path. No retries happen inside it (Q5): a `RoomServiceV1` call that times out at 2 s fails the booking with a 503-class error and rolls back cleanly.

## Latency Budget — GET /rooms/availability

| Step | Budget |
|------|--------|
| JWT validation | ≤ 5 s hard timeout (Contract 1) |
| BusinessHoursConfig + Holiday read | cached (ConfigComponent TTL cache), no DB hit on warm path |
| RoomServiceV1.getRooms + getBookings per room | ≤ 2 s timeout per call (Q5) |
| SchedulingKernelV1.computeAvailability (pure) | negligible at 100 rooms × small booking sets |

## Pagination Bound

- `pageSize` defaults to 20; a **hard cap of 100** applies. Larger values are clamped to 100 and the response reports the effective page size (Q4, refines BR5.1).
- Bound rationale: prevents a single list request from scanning unbounded rows and protects the 50-concurrent-user target (NFR1.3) from a pathological client.

## Resource Constraints

- Single PostgreSQL instance (pilot scale); the exclusion constraint on `(room_id, tsrange)` is the concurrency backstop for double-booking races — a lost race surfaces as a constraint violation mapped to 409 + suggestions, not as a latency cliff.
- Config reads (business hours, holidays, rate-limit values) go through a TTL cache so the availability hot path does not touch config tables.
- Idempotency keys are never purged (BR1.5); at pilot scale this is unbounded growth but negligible in size — noted under scalability-requirements.md.

## Benchmarks / Verification

- Requirement-driven tests (Minimal test strategy) assert: availability p95 < 200 ms and booking creation p95 < 500 ms are **not** load-test-certified in the pilot (ASM5: success measured by manual testing); they are recorded as targets the NFR Design stage instruments (latency histograms per Q2 option B was not selected — counters and logs only), so verification is functional, not benchmarked.
- A timeout or failure of any `RoomServiceV1` call must surface as a 503-class error within the 2 s budget and must roll back the transaction with no booking and no audit row (BR4.1).
