# Monitoring Design — u5-audit (AuditUnit)

> **Unit**: U5 AuditUnit (`service`)
> **Upstream**: observability-design.md (NFR4.1–NFR4.3, structured JSON log lines), performance-design.md, reliability-design.md, security-design.md, scalability-design.md, logical-components.md, functional-spec.md, contract-summary.md
> **Confirmed answers**: infrastructure-design-questions.md Q3 (self-hosted stack), Q6 (staging only)

## Collection Mechanism

The monolith emits structured JSON log lines to stdout (the `audit_write` and `audit_query`
signals from observability-design.md); the compose logging configuration collects container
logs into the self-hosted log stack (Loki or equivalent), and alerts are log-derived metric
filters. No metrics registry or exporter is used — Q5=B of NFR Design holds end to end.

## Metrics & KPIs

| Metric | Source | Threshold | Why it matters |
|--------|--------|-----------|----------------|
| Audit write failure rate | `audit_write` log lines with `outcome: insert_failed` (log metric filter) | ≥ 1 failure | An audit insert failure blocks bookings (BR1.3) — it is a booking outage in progress, and this unit's health + error-rate metric in one (NFR4.1) |
| GET /audit p95 latency | `audit_query` log lines' `duration_ms` (log-derived p95 over a rolling window) | p95 > 300ms sustained 5 min (NFR1.2 of performance-design.md) | Protects the confirmed query budget; slower-than-target is the early signal before the budget breaks at scale (NFR4.2) |
| Audit table growth (rows/day) | Table-level measurement — a periodic row count (`SELECT count(*)` run by the operator's script or the scalability trigger's measurement point), not the query line's filtered `total` | Informational only — no alert (NFR4.3) | Feeds the scalability trigger table (index extension, then partitioning) |

Note carried from the review of NFR Design: the query line's `total` is the *filtered* result
count (BR2.2) and exists only when admins query — the table-growth signal is measured at the
table level, with the query-line total at best a lower bound.

## Alerts

| Alert | Condition | Severity | Routes to |
|-------|-----------|----------|-----------|
| Audit write failure | ≥ 1 `insert_failed` line | Critical (booking impact) | Team's immediate channel — bookings are being rejected until resolved |
| Audit query latency | GET /audit p95 > 300ms for 5 consecutive minutes | Warning | Team's normal channel — early signal, no user impact yet |
| Audit table growth | none | — (informational) | Dashboard panel only |

Severity thresholds sit below their SLO breach on the warning path (5-minute sustained breach)
so there is time to remediate before the budget breaks; the write-failure alert has no grace
period because a failure is already a live booking outage.

## SLIs / SLOs

| SLI | SLO target | Measurement window |
|-----|-----------|-------------------|
| Audit insert success rate | 100% (fail-closed design: any insert failure rolls the booking back) | Rolling 30 days (or since deployment — staging lifetime) |
| GET /audit p95 latency | < 300ms | Rolling 5 minutes for alerting; daily review for trend |
| Audit insert p95 | < 50ms | Per-deployment load check and the staging load exercises of WF4 |

## Logs & Tracing

- **Log aggregation**: monolith → stdout (JSON) → compose logging driver → log stack (Loki or
  equivalent) on the same host. Field names are fixed by observability-design.md:
  `signal`, `event_type`, `booking_id`, `outcome`, `error_code`, `duration_ms`, `request_id`.
- **Correlation id**: `request_id` propagated from the incoming HTTP request (query line) and
  from the booking operation's context (write line) — one investigation for a failed insert.
- **Tracing**: none for this release (workshop scope, observability-design.md); the request id
  is the correlation mechanism. If tracing arrives later, the two instrumented points join it.
- **Dashboard specification**: one panel per signal — audit write failures (count + rate by
  `event_type`), GET /audit latency (p95 with p50 context), audit row-count trend. Panel data
  comes from the log-derived metrics above.

## Traceability

- NFR4.1 → write-failure metric from `audit_write` lines, Critical alert, no grace period.
- NFR4.2 → p95 from `audit_query` durations, Warning alert after 5-minute breach.
- NFR4.3 → table-level growth measurement, informational panel only.
- Correlation id propagation → `request_id` on both lines (observability-design.md).