# Performance Design — u5-audit (AuditUnit)

> **Unit**: U5 AuditUnit (`service`)
> **Upstream**: performance-requirements.md (NFR1.1–NFR1.3), security-requirements.md, scalability-requirements.md, reliability-requirements.md, observability-requirements.md, tech-stack-decisions.md, functional-spec.md, contract-summary.md (Contracts 4/6/7)
> **Confirmed answers**: nfr-design-questions.md Q2 (A), Q3 (A), Q6 (A)

## Design Solution

### Insert path — same transaction, one statement (NFR1.1)

The audit insert is a single parameterized `INSERT ... VALUES (...)` executed on the booking
transaction's existing connection (Q6=A — no dedicated pool). It adds no round trip: the
connection is already open inside the transaction, so the audit share of the booking p95 budget
is one statement execution plus one local commit share.

- Budget: p95 < 50ms measured around `AuditServiceV1.logEvent` (Contract 4), inside the booking
  transaction (BR1.3). The insert must never open a connection of its own — a second connection
  per booking would both break same-transaction semantics and double pool pressure.
- The insert is excluded from N+1 patterns by construction: it is one row per real state change
  (BR1.6); idempotent replays never reach the call (functional-spec.md WF1 step 6).
- No caching layer applies to the write path: the row must be durable before commit (NFR3.1 of
  reliability-requirements.md). A write-behind or buffered insert is rejected by design.

### Query path — single index, scan of recent rows (NFR1.2)

`GET /audit` p95 < 300ms is served from one composite index on `(timestamp DESC)` (Q2=A):

```sql
CREATE INDEX idx_audit_timestamp ON audit_log (timestamp DESC);
```

- Filters (`action`, `userId`, `roomId`, `startDate/endDate` per BR2.2) are applied as predicate
  filters over the index-ordered scan. At pilot scale (5–10 rooms, small admin subset of 50
  concurrent users) the recent-row window is small; the query plan stays index-driven on the
  ORDER BY and filter-cheap on the result set.
- Why not per-filter composite indexes (Q2 B/C): every extra index taxes the insert path, which
  shares the booking budget (NFR1.1). The scalability trigger in scalability-requirements.md is
  the checkpoint: if sustained p95 breaks 300ms, the filter-matching composite indexes
  `(roomId, timestamp DESC)` and `(user_id, timestamp DESC)` are the first response.
- `SELECT` is the only read privilege the app role holds on the audit table (BR1.4); queries are
  parameterized exclusively (NFR2.7 of security-requirements.md) — no plan-cache pollution from
  concatenated literals.

### Pagination — offset, bounded by contract shape (NFR1.2)

Offset pagination exactly as Contract 7 defines it (`page`, `pageSize` default 50, `total`) —
Q3=A. A `COUNT(*)` over the filtered set supplies `total`; the pilot-scale row count makes the
count cheap. Deep-page offset degradation is accepted and reversible: the cost is linear in
`OFFSET` and the scalability trigger covers it. No keyset migration in this release.

### Resource envelope — no dedicated resources (NFR1.3)

The audit module allocates no connections, threads, timers, or caches of its own:

- Reads use the monolith's shared connection pool, one connection per admin request, released on
  response.
- Writes use the caller's (BookingUnit's) transaction connection only.
- No background jobs: no purge (BR1.8), no aggregation, no async pipeline (rejected in
  tech-stack-decisions.md).

## Performance Budgets

| Operation | Budget (p95) | Owner of the instrument |
|-----------|--------------|------------------------|
| Audit insert | < 50ms | `logEvent` timing histogram (observability-design.md) |
| GET /audit | < 300ms | HTTP-boundary p95 (observability-design.md) |
| Booking create envelope share | ≤ 50ms of the 500ms | booking-flow budget (U4 owns the rest) |

## Rejected Alternatives

- **Keyset pagination** — cannot return a cheap `total` and does not fit the confirmed
  `page` parameter shape; revisit only with the scalability trigger.
- **Dedicated audit connection pool** (Q6=B) — would add a second connection per booking
  transaction, which contradicts same-transaction semantics.
- **Read replicas / sharding** — rejected in scalability-requirements.md for this release.

## Traceability

- NFR1.1 → single-statement same-transaction insert, no dedicated pool.
- NFR1.2 → `(timestamp DESC)` index, offset pagination, parameterized filters.
- NFR1.3 → zero dedicated resources; module shares the monolith envelope.