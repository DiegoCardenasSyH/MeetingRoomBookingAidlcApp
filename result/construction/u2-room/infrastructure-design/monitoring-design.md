# Monitoring Design — u2-room (RoomUnit)

> **Unit**: u2-room (RoomUnit, `service`) — Room catalog management
> **Consumes**: observability-design.md (NFR-OBS-1–9, SLI/SLO), infrastructure-specification.md, infrastructure-design-questions.md (Q2: A — Alertmanager to shared team channel)
> **Platform**: the shared self-hosted Prometheus + Loki + Alertmanager stack (Q1 answer A: inherited as-is). Tabular per stage convention.

---

## Metrics & KPIs

| Metric | Source | Threshold (recorded; see Alerts) | Why it matters |
|--------|--------|----------------------------------|----------------|
| Request rate per room endpoint (`GET /rooms`, `GET /rooms/{roomId}`, `POST /rooms`, `PUT /rooms/{roomId}`, `DELETE /rooms/{roomId}`) | Shared request-metrics middleware, room route label (NFR-OBS-1) | — | Health signal per endpoint; shows pilot load profile (NFR1.3) |
| Latency histogram per room endpoint | Same middleware (NFR-OBS-1) | p95 budget: 100ms reads / 200ms writes (NFR1.4) | NFR1.4 budget compliance; SLI (latency) source |
| HTTP 5xx rate per room endpoint | Same middleware (NFR-OBS-2) | 1% sustained | Error-rate health metric per the Operation guardrail |
| Deactivation-conflict counter (`room_deactivation_conflicts_total`, by cause: `blocking_bookings` / `name_collision`) | Named counter incremented in room handlers (NFR-OBS-3) | Informational — no alert | Domain-conflict signal distinct from client-misuse 4xx noise |
| 4xx counts per room endpoint by status code | Same middleware (NFR-OBS-4) | — | Distinguishes 401/403/400/409 client errors from server faults |

## Alerts

| Alert | Condition | Severity | Routes to |
|-------|-----------|----------|-----------|
| Room endpoints error rate | Sustained room-endpoint 5xx rate > 1% over 5 minutes | P2 (ticket) | Alertmanager → shared team channel (chat webhook), per Q2 answer A — same destination as u1-auth's alerts |
| Room endpoints latency breach | Room-endpoint p95 over the NFR1.4 budget (100ms reads / 200ms writes) for 10 minutes | P2 (ticket) | Alertmanager → shared team channel |
| Deactivation conflicts | — | — | Not an alert (NFR-OBS-3: informational); visible on the shared dashboard |

Thresholds sit below any SLO breach with time to remediate (Operation guardrail). No formal SLO is committed for v1 (ASM5 manual verification), so P1 paging is not configured at workshop scale.

## SLIs / SLOs

| SLI | SLO target | Measurement window |
|-----|-----------|--------------------|
| Latency: fraction of room-endpoint requests under the NFR1.4 budget | None committed for v1 (ASM5 manual verification); recorded so a production SLO can be set from measured data | Rolling window set when an SLO is committed |
| Availability: `successful_requests / total_requests` per room endpoint (2xx/4xx vs 5xx) | None committed for v1 | Rolling window set when an SLO is committed |

## Logs & Tracing

| Aspect | Design |
|--------|--------|
| Log aggregation | Shared Loki stack (inherited): structured request logs to stdout → Loki; every room-endpoint request logged with `room_id` where the request names one, method, path, status, duration, authenticated user id (NFR-OBS-5); no masking needed (non-personal data) |
| Boundary error logging | Token validation failures, database errors on room/bookings reads, and failed BR2.4 precondition reads logged with diagnostic context — never swallowed (NFR-OBS-6) |
| Tracing | None for u2-room in v1 (NFR-OBS-7): single monolith, no process-boundary crossings; spans on `getBookings` deferred unless u4-booking integration needs them |
| Dashboards | Room endpoints appear on the shared monolith dashboard: per-endpoint rate, latency histogram, 5xx rate, 4xx breakdown, deactivation-conflict counter (NFR-OBS-9); no dedicated u2-room dashboard |
