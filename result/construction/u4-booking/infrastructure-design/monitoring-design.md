# Monitoring Design — u4-booking (BookingUnit)

> **Stage**: Infrastructure Design (Construction)
> **Unit**: u4-booking (U4 BookingUnit, `service`)
> **Derived from**: observability-design.md + infrastructure-design-questions.md answers (Q1 shared stack, Q4 dashboard timing)
> **Platform note**: the collection, storage and display infrastructure is the inherited self-hosted stack (Prometheus scrape, Promtail→Loki, Grafana). This document is the unit's monitoring content on that stack.

---

## Metrics & KPIs

All metrics come from the in-process registry exposed on the inherited `GET /metrics` (Prometheus text format, scraped at 15 s). Counters register at startup and increment at the point of outcome (OBS-u4.3). **No latency histograms** — the p95 targets (NFR1.1/NFR1.2) remain design targets verified functionally in the pilot, not dashboard-visible series.

| Metric | Source | Threshold | Why it matters |
|--------|--------|-----------|----------------|
| `bookings_created_total{outcome=success\|conflict\|rejected\|error}` | app counter (OBS-u4.3) | dashboard trend; no v1 alert threshold | Booking volume and outcome mix: `conflict` is the healthy double-booking guard working (BR1.3), a rise in `error` signals defects or upstream trouble |
| `bookings_cancelled_total{outcome, canceller_role=owner\|admin}` | app counter (OBS-u4.3) | dashboard trend; no v1 alert threshold | Cancellation behaviour split owner/admin (BR2.1/BR2.2); cancellations free slots immediately (BR2.3), so the created-vs-cancelled spread drives capacity reading |
| `booking_requests_failed_total{error_class=unauthorized\|forbidden\|invalid\|conflict\|not_found\|upstream_timeout\|server_error}` | app counter (OBS-u4.3) | dashboard trend; no v1 alert threshold | Failed requests by RFC 7807 class; a spike in `upstream_timeout` points at RoomUnit slowness (REL-u4.3), `server_error` at pool or DB trouble |
| `process_uptime_seconds` | app gauge | dashboard panel; resets on restart | Liveness, mirroring `/health` |
| `/health` probe (liveness + `SELECT 1` deep check) | app endpoint (REL-u4.2, OBS-u4.2) | unhealthy → restart automation candidate; no v1 alert rule | The one deep check: DB connectivity loss shows here before booking writes fail visibly |
| bookings table row count | Grafana panel over PostgreSQL / dashboard SQL panel | growth trend (SC-u4.3) | First operational growth signal: booking and audit rows grow monotonically (NFR4.1, no purge in v1) |
| scrape `up` (app, prometheus, loki, pg) | Prometheus target health | any target down 2 scrapes → dashboard panel | Monitoring the monitoring — the stack itself must stay observable |
| pg container health | compose healthcheck | unhealthy → dashboard panel | Database down = all booking reads/writes down (fail-closed, no degraded mode) |

**Config cache effectiveness** rides no dedicated metric in v1 (counters-only baseline); a config cache miss is invisible — acceptable because the miss path is one indexed DB read, and the config object is tiny (performance design Q4).

## Alerts

**No booking alert rules in v1** — the requirements stage chose dashboards-only for the pilot, and this design honours that (recorded, not omitted by accident). Alertmanager is inherited and stays configured for u1-auth's rules only. The metrics above are emitted now so that adding rules later needs **no code change**; if an SLO is adopted, thresholds are set below the SLO breach point per the org operation guardrails.

Deferred candidates (recorded so the operation phase does not start from zero):

| Alert (deferred) | Condition | Severity when adopted | Routes to |
|------------------|-----------|----------------------|-----------|
| BookingCreateErrorSpike | `bookings_created_total{outcome="error"}` rate rises above its trailing-week p95 for 5 min | ticket | team backlog |
| BookingHealthDown | `/health` deep check failing for 2 min | page | on-call (team channel) |
| BookingUpstreamTimeouts | `booking_requests_failed_total{error_class="upstream_timeout"}` rate > baseline for 10 min | ticket | team backlog |

## SLIs / SLOs

**Best-effort pilot stance** (reliability design): no SLO is committed; SLIs are measured and charted so an SLO can be adopted later with no new plumbing.

| SLI | SLO target | Measurement window |
|-----|-----------|-------------------|
| Request success rate per endpoint (non-5xx / total, from request-outcome counters and log lines) | measured, not committed | 5 min rolling; charted |
| Uptime as seen by the `/health` probe (liveness + deep DB check) | measured, not committed | 30-day rolling window, charted |
| DB connectivity (deep check result) | measured, not committed | per scrape |

## Logs & Tracing

- **Aggregation (inherited)**: app stdout — one structured JSON line per request outcome (`method`, `path`, `status`, `userId`, `role`, `durationMs`, request/correlation ID) and domain event lines (`BookingCreated`/`BookingCancelled` with `bookingId`, `userId`, `roomId`, `action`, `outcome`, error class on failures) — shipped by the existing Promtail → Loki, label-partitioned `service=booking-unit`, `env=staging`; Loki retention unchanged (90 days).
- **Correlation**: the request ID ties a request's lines together; `bookingId` ties create/cancel log lines to the audit event written in the same transaction (Contract 4 carries the idempotency key for creates) — an incident on one booking traces across the log view and the audit view. **No distributed tracing**: all collaborators are in-process (Contracts 1–4), so there is no cross-service trace to follow; request-ID correlation is sufficient (recorded out-of-scope).
- **Log hygiene**: no secrets, tokens, or full request bodies; the optional cancellation reason is logged only as present/absent (user content, SEC-u4.2).
- **Dashboard specification (staging booking dashboard, OBS-u4.3 — built in the operation phase per Q4)**:
  | Panel | Source | Notes |
  |-------|--------|-------|
  | Bookings created / cancelled over time | `rate(bookings_created_total[5m])`, `rate(bookings_cancelled_total[5m])` stacked by `outcome` | volume + outcome mix |
  | Failure counts by class | `booking_requests_failed_total` by `error_class` | 401/403/400/409/503-class split |
  | Health status | `/health` probe result + `process_uptime_seconds` | liveness and deep DB check |
  | Booking-table row counts | SQL panel over the bookings/audit tables | SC-u4.3 growth signal |
  Datasources are the already-provisioned Prometheus and Loki; the dashboard is a Grafana provisioning job in the operation phase, not new infrastructure.

## Stack Topology

No new components — every row is the inherited u1-auth monitoring stack, unchanged:

| Component | Container | Resource limit | Retention |
|-----------|-----------|----------------|-----------|
| Prometheus | prometheus | 0.25 vCPU / 512 MB (inherited) | 30 days metrics |
| Loki | loki | 0.25 vCPU / 512 MB (inherited) | 90 days logs |
| Promtail | promtail | 0.1 vCPU / 128 MB (inherited) | — |
| Grafana | grafana | 0.25 vCPU / 256 MB (inherited) | — |
| Alertmanager | alertmanager | 0.1 vCPU / 128 MB (inherited) | — |

---

## Traceability

Every metric row implements an OBS-u4.3 catalogue entry from observability-design.md 1:1; the no-alerting and no-histogram choices are recorded requirements-stage decisions, not omissions. The dashboard spec is deferred to the operation phase by the Q4 answer, matching u1-auth's sequencing. Full NFR mapping lives in traceability.json.

## Upstream Sources

This document consumes: `observability-design` (metric catalogue, log schema, SLI/SLO stance, dashboard scope), `performance-design` (no-histogram rationale, config-cache miss cost), `reliability-design` (best-effort SLO stance, `/health` deep check, fail-closed failures), `scalability-design` (row-count growth signal SC-u4.3), `security-design` (log hygiene, no gateway-side double counting of 429s), `logical-components` (metrics registry and health endpoint ownership), `functional-spec` (error classes and workflows the counters mirror), `contract-summary` (in-process collaborators — no tracing surface), and `components` (config entity ownership behind the cache).
