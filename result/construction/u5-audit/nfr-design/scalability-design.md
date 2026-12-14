# Scalability Design — u5-audit (AuditUnit)

> **Unit**: U5 AuditUnit (`service`)
> **Upstream**: scalability-requirements.md (load projections, triggers), performance-requirements.md, reliability-requirements.md, security-requirements.md, observability-requirements.md, tech-stack-decisions.md, functional-spec.md, contract-summary.md (Contracts 4/6/7)
> **Confirmed answers**: nfr-design-questions.md Q2 (A), Q6 (A)

## Scaling Model

The audit unit is a stateless module of the monolith (Q4=A of tech stack): it holds no
in-process state, no caches, no buffers, no timers — all state is in PostgreSQL. It therefore
scales horizontally exactly with the monolith, which replicates behind the load balancer; no
module-specific instance is created or capped.

- **Writers**: BookingUnit only, inside booking transactions. Concurrent inserts serialize on
  PostgreSQL row locking (MVCC) — the module adds no lock of its own. Idempotent replays never
  reach the insert (BR1.6), so no replay pressure.
- **Readers**: admin `GET /audit` only, read-only against committed rows; no contention with the
  write path beyond normal MVCC. Reads share the monolith's connection pool (Q6=A).

## Data Partitioning Strategy

None in this release — single audit table, no sharding, no read replicas. The write load is a
small constant per booking operation and the read load is an admin subset of pilot scale
(5–10 rooms, 50 concurrent users). Table growth is unbounded (BR1.8) but slow at pilot volume;
the `(timestamp DESC)` index (Q2=A) keeps query cost governed by page size, not table size.

## Capacity Thresholds & Planned Responses

Carried verbatim from the requirements' trigger table; the design's answer to each:

| Trigger | Planned response |
|---------|------------------|
| GET /audit p95 > 300ms sustained at pilot load (NFR1.2) | Add the filter-matching composite indexes (`(roomId, timestamp DESC)`, `(user_id, timestamp DESC)`), confirm the page-slice query plan. This is a deployment-time change: indexes build on the live table with no code change. |
| Index maintenance pushes the insert above 50ms p95 (NFR1.1) | Re-evaluate the index set first; if still insufficient, timestamp-range partitioning of `audit_log` (partitions are invisible to the query surface — the `(timestamp DESC)` index plan carries over per-partition). |
| A future audit-service split is wanted | The audit-scoped DB role and table namespace (tech-stack-decisions.md) keep extraction a configuration change: re-point the role grants, extract the module. No data migration of the audit table is implied. |

## Queue-Based Decoupling — Rejected

An async or queued audit write is rejected permanently for this unit: the insert must commit
inside the booking transaction (BR1.3, NFR3.1 of reliability-requirements.md). Strong
consistency is a correctness property here (a missing audit row is a data-loss class), not a
throughput property; queueing trades correctness for throughput that pilot scale does not need.

## Statelessness Checklist

- No in-process audit state: the module reads and writes rows and returns.
- No request-affinity requirement: any monolith replica can serve any admin query and any
  booking transaction can call `logEvent` (Contract 4 is process-local by definition of the
  monolith, and the caller supplies the transaction connection).
- No configuration state of its own: defaults (`pageSize` 50) come from the contract, not from
  mutable module state.

## Traceability

- Write/reads load projections → stateless module, MVCC concurrency, shared pool.
- Table growth trigger → index extension plan, then partitioning plan.
- Extraction path → role/namespace isolation from tech-stack-decisions.md.
- Scaling constraint (no async write) → rejected queue-based decoupling, same-transaction
  design retained.