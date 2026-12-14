# Scalability Requirements — u5-audit (AuditUnit)

> **Unit**: U5 AuditUnit (`service`)
> **Upstream**: requirements.md (NFR1.3, NFR4.1), contract-summary.md (Contract 4/7), functional-spec.md, rules.md
> **Confirmed answers**: nfr-requirements-questions.md Q1 (A), Q4 (A)

## Load Projections

- **Write load**: one audit row per committed booking operation (~2 rows per create-then-cancel booking cycle). Driven entirely by booking volume; no other writers.
- **Read load**: admin-only queries (BR1.5); pilot scale of 50 concurrent users (NFR1.3-inception) with an expected small admin subset. p95 budget: 300ms (NFR1.2 of performance-requirements.md).
- **Table growth**: indefinite retention (BR1.8) with no purge — the audit table grows without bound. At pilot volume (5–10 rooms) this is slow; pagination (BR2.1, default pageSize 50) and the `timestamp DESC` index keep query cost independent of table size.

## Scaling Strategy

- **Horizontal scaling**: the audit unit is a module of the monolith (Q4=A). It scales with the monolith as a stateless service behind the load balancer — the audit module holds no in-process state; all state is in PostgreSQL.
- **No sharding or read replicas** in this release: write volume is a small constant per booking and the monolith's shared connection pool serves reads. Revisit only if the query budget breaks (see triggers below).

## Capacity Planning & Data Growth

| Horizon | Trigger | Planned response |
|---------|---------|------------------|
| Pilot | GET /audit p95 > 300ms sustained at pilot load (NFR1.2) | Verify/extend indexes (`timestamp DESC` composite with action/roomId/userId filters), confirm page-slice query plan |
| Growth | Table grows past a point where index maintenance slows the insert above 50ms p95 (NFR1.1) | Re-evaluate index set; consider table partitioning by timestamp range |
| Extraction | A future audit-service split is wanted (Q4 kept monolith-shared) | The audit-scoped DB role and its table namespace keep the split a configuration change, not a data migration |

## Concurrency Targets

- **Writers**: BookingUnit only, inside booking transactions — concurrent inserts serialized by row locking, not by the audit module. Idempotent replays never reach the insert (BR1.6), so no duplicate-write pressure.
- **Readers**: admin GET /audit is read-only against committed rows; no lock contention with the write path beyond normal PostgreSQL MVCC.

## Scaling Constraints

- The audit insert must stay inside the booking transaction (BR1.3) — it cannot be made asynchronous or queued for throughput; any such change would break strong consistency and is out of scope for this release.
