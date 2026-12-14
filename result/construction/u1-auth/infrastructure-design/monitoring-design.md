# Monitoring Design — u1-auth (AuthUnit)

> **Stage**: Infrastructure Design (Construction)
> **Unit**: u1-auth (AuthUnit)
> **Derived from**: observability-design.md + infrastructure-design-questions answers (Q4: self-hosted Prometheus + Loki)

---

## Metrics & KPIs

| Metric | Source | Threshold | Why it matters |
|--------|--------|-----------|----------------|
| `auth_login_total{result}` | app counter (OD2.1) | success rate < 99.5% over 5 min | Login is the auth entry point; drops signal DB or bcrypt trouble |
| `auth_token_validation_total{result}` | app counter | success rate < 99.9% over 5 min | Validation guards every protected endpoint — highest blast radius |
| `auth_token_validation_latency_seconds` | app histogram | p99 > 10 ms over 5 min | PR1.1 target; rising p99 means CPU contention or cache miss storm |
| `auth_login_latency_seconds` | app histogram | p95 > 200 ms over 5 min | PR1.2; bcrypt+DB budget |
| `auth_refresh_latency_seconds` | app histogram | p95 > 150 ms over 5 min | PR1.3 |
| `auth_refresh_total{result}` | app counter | success rate < 99.5% over 5 min; any `reused` result > 0 | Refresh health and BR1.3 token-reuse detection — a `reused` event is a possible stolen-token signal |
| `auth_lockout_total` / `auth_lockout_active` | app counter/gauge | > 20 lockouts/min | Brute-force indicator (security review trigger) |
| `auth_db_pool_usage` | app gauge | > 90% for 2 min | Pool exhaustion precursor to 503s |
| `auth_cache_hit_ratio` | app gauge | < 80% for 15 min | Cache effectiveness; cold cache shifts load to DB |
| `auth_audit_buffered` / `auth_audit_dropped_total` | app gauge/counter | dropped_total increases | Audit integrity during outages (RD2.2) |
| scrape up (app, prometheus, loki, pg) | prometheus target health | any target down 2 scrapes | Monitoring the monitoring — stack must be observable |
| pg container health | compose healthcheck | unhealthy | Database down = login/refresh down (degraded mode RD2.1) |

## Alerts

| Alert | Condition | Severity | Routes to |
|-------|-----------|----------|-----------|
| AuthLoginDown | login success < 99.7% for 2 min | page | on-call (workshop: team channel + phone) |
| AuthValidationDown | validation success < 99.95% for 2 min | page | on-call |
| AuthValidationLatencyHigh | validation p99 > 8 ms for 5 min | ticket | team backlog |
| AuthLockoutSpike | lockouts > 20/min for 5 min | ticket | team + security review |
| AuthDBPoolExhausted | pool > 85% for 2 min | ticket | team backlog |
| AuthCacheHitLow | cache hit < 80% for 15 min | ticket | team backlog |
| AuthAuditDropped | `auth_audit_dropped_total` increases | ticket | team backlog |
| ScrapeTargetDown | any scrape target down 2 consecutive scrapes | ticket | team backlog |

Page thresholds sit below SLO breach (operation-phase guardrail: alerts fire before the SLO is violated, leaving remediation time); ticket thresholds match the SC3.1 warning bands. Alert delivery: Prometheus Alertmanager (co-located container) → webhook to the team chat channel. Page = immediate channel ping; ticket = daily digest. Escalation path and runbook links are finalized in the operation phase (incident-response setup).

## SLIs / SLOs

| SLI | SLO target | Measurement window |
|-----|-----------|-------------------|
| Login success rate | > 99.5% | 5 min rolling; reported monthly |
| Token validation success rate | > 99.9% | 5 min rolling |
| Validation latency p99 | < 10 ms | 5 min rolling |
| Login latency p95 | < 200 ms | 5 min rolling |
| Availability (synthetic probe of `/health/ready`) | 99.9% monthly | 30-day calendar window |
| Audit event loss | 0 dropped events | per incident (target; buffer overflow excursions reported) |

**Recorded tension**: the 99.9% monthly availability SLO is at risk on the single-VM stop-and-replace topology (each deploy has a downtime window; Q7 downgraded DR). In v1 this SLO is aspirational and tracked, not guaranteed — deploys are scheduled off-peak, and the SLO is revisited when production arrives (OQ-ID1).

## Logs & Tracing

- **Aggregation**: app stdout (pino JSON, OD3.1 schema) → Promtail → Loki; label partitioning `service`, `env`, `level`; 90-day retention (Q4 requirements)
- **Correlation**: `request_id` on every line (OD3.3); Loki query by `request_id` reconstructs one request's auth flow; no distributed tracing (Q7 requirements) — `request_id` propagation across in-process units is the correlation contract
- **Redaction**: enforced in pino serializer (SR3.3); verified by a log-scan test in Build and Test
- **Dashboards** (Grafana, provisioned in operation phase): Auth overview, Security, Capacity — panel specs per OD5

## Stack Topology

| Component | Container | Resource limit | Retention |
|-----------|-----------|----------------|-----------|
| Prometheus | prometheus | 0.25 vCPU / 512 MB | 30 days metrics |
| Loki | loki | 0.25 vCPU / 512 MB | 90 days logs |
| Promtail | promtail | 0.1 vCPU / 128 MB | — |
| Grafana | grafana | 0.25 vCPU / 256 MB | — |
| Alertmanager | alertmanager | 0.1 vCPU / 128 MB | — |

---

## Traceability

Every monitoring row above implements an OD2.1/OD4.1 catalogue entry from observability-design.md; thresholds are copied 1:1 so the design and the deployed configuration cannot drift. Full NFR mapping lives in traceability.json.
