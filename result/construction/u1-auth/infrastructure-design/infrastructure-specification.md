# Infrastructure Specification — u1-auth (AuthUnit)

> **Stage**: Infrastructure Design (Construction)
> **Unit**: u1-auth (AuthUnit)
> **Derived from**: infrastructure-design-questions answers (Q1–Q7 + DR follow-up) + nfr-design artifacts

---

## Deployment

| Facet | Choice | Rationale |
|-------|--------|-----------|
| Compute model | Docker containers on a single VM via docker-compose (Q1) | Workshop-minimal; all three logical components (TokenService, CredentialService, TokenStore) ship in one container image per LC1–LC3 packaging (monolith per contract-summary) |
| Networking topology | Bridge network inside the VM; auth routes published on host port behind the gateway/reverse proxy; `/metrics` and `/health/*` bound to localhost/internal interface only | OD1.1 internal-only metrics; RD1.4 probe endpoints reachable for local monitoring |
| Storage strategy | Named Docker volumes: `pgdata` (PostgreSQL), `prom-data`, `loki-data` (Q3, Q4) | All state lives on the host VM; volumes survive container restarts |
| Environments | Staging only (Q2) | Pilot workshop; no production environment exists yet — the team's production-gate practice activates when one is added |
| IaC approach | docker-compose.yml + `.env.example` in the app repo (versioned); deployment is `docker compose up -d` | No CI platform (Q5); reproducibility comes from the committed compose file, not a platform |
| Resource sizing | Single VM: 2 vCPU / 4 GB RAM / 40 GB disk. App container 0.5 vCPU / 256 MB limit; PG container 1 vCPU / 1 GB; Prometheus 0.25 vCPU / 512 MB; Loki 0.25 vCPU / 512 MB | SL3.1 pilot sizing fits one host with monitoring co-located |
| Multi-replica | **Deviation, recorded**: one app container in v1; SC1.1's pilot model of 2 replicas is NOT met on this platform (docker-compose scale-up is manual and login-burst math assumed both). Accepted for workshop staging; revisit before any production exposure | Single-VM choice makes the 2-replica pilot sizing a manual, untested path; recorded rather than silently dropped |

---

## Infrastructure Services

| Service | Role | Configuration | Notes |
|---------|------|---------------|-------|
| PostgreSQL 16 (container) | database | 1 vCPU / 1 GB, single instance, named volume `pgdata`, `sslmode` off (in-VM bridge network; TLS terminated at gateway for client traffic) | Q3: DR downgraded to manual `pg_dump` volume backups — RL3.1/RL4.1 objectives NOT met in v1 (recorded deviation) |
| Volume backup job (cron on VM) | database backup | Nightly `pg_dump` to a backup volume + weekly full copy to external storage | Q7 follow-up choice 1: RTO measured in hours (manual restore) |
| Prometheus (container) | metrics | Scrape config targets `app:3000/metrics` at 15 s interval; 30-day retention on `prom-data` | Q4/OQ-OD1; implements OD1.1 pull model |
| Loki (container) | log aggregation | Receives app stdout via Promtail container reading docker logs; 90-day retention (Q4 requirements) | Implements OD3.1/OD3.3 log shipping |
| Promtail (container) | log shipper | Docker service discovery; attaches labels `service=auth-unit`, `env=staging` | Enables dashboard filtering |
| Grafana (container) | dashboards | Pre-provisioned datasources (Prometheus, Loki); dashboards built in operation-phase observability setup | OD5 dashboards |
| Alertmanager (container) | alerting | Routes Prometheus alerts to the team chat webhook (page = immediate ping, ticket = daily digest) | OD4.1 escalation |
| Reverse proxy (existing gateway or caddy container) | load-balancer / tls | TLS termination, security headers (SR4.4), routing to app container; rate limiting at this layer (NFR2.3) | Single point of ingress on the VM |

No cache, queue, search, CDN, or DNS services are provisioned: the token cache is in-process (CD1.1), there are no queues (Q7 requirements), and staging-only workshop scope has no CDN/DNS needs beyond the gateway.

---

## Shared Infrastructure

| Shared Resource | Owner Unit | Consumer Units | Access Boundary |
|-----------------|-----------|----------------|-----------------|
| PostgreSQL instance (staging VM) | BookingUnit (schema owner for booking tables) | AuthUnit (users, refresh_tokens schemas), RoomUnit, AuditUnit | Separate schemas per unit; AuthUnit connects with a role limited to its own schemas; no cross-schema writes |
| Loki / Prometheus stack | Operations (platform) | All units | Each unit emits its own metrics/logs; dashboards are shared views, data is label-partitioned by service |
| Reverse proxy / gateway | BookingUnit (public API owner per Contract 7) | AuthUnit (auth routes), all units | Auth routes mounted under the shared gateway; AuthUnit owns its route handlers only |

---

## Deployment Topology (text)

```
[ VM: staging ]
  ├─ reverse proxy (TLS, headers, rate limit) ── :443 public
  │     └─ auth-app container (Fastify) :3000  ── /metrics, /health internal
  │           └─ pg container :5432 (volume pgdata)
  ├─ prometheus :9090 ── scrapes app:3000/metrics
  ├─ alertmanager :9093 ── webhook to team chat
  ├─ loki :3100 ←─ promtail (docker logs)
  └─ grafana :3001 (internal)
```

---

## Traceability (summary — full mapping in traceability.json)

| NFR design decision | Infrastructure answer |
|---------------------|----------------------|
| CD1.2 pool, SC1.1 stateless | App container limits; manual scale-up path |
| SD1.2 secret rotation | `.env` update + `docker compose up -d` redeploy; overlap window honoured by keeping `JWT_SECRETS` list |
| SD2.2 lockout | No infra dependency — lives in the shared PG instance |
| RD1.4 probes | Compose healthchecks wired to `/health/live` and `/health/ready` |
| RD2.2 audit buffer | In-app; no infrastructure |
| RD3.1/RL4.1 DR | **Downgraded**: nightly pg_dump + manual restore; objectives not met in v1 |
| OD1.1 pull metrics, stdout logs | Prometheus scrape + Promtail→Loki |
| RL3.1 backup | Nightly pg_dump cron (downgraded from managed snapshots) |

---

## Upstream Sources

This specification consumes: `performance-design` (container limits, pool sizing from CD1.2/SC1.1), `security-design` (secret rotation surface, TLS/header termination for SR4.4, lockout has no infra), `scalability-design` (stateless replica path, SC3.1 thresholds inform limits), `reliability-design` (healthchecks for RD1.4, audit buffer needs none, DR downgrade for RL3.1/RL4.1), `observability-design` (Prometheus/Loki/Grafana stack for OD1.1/OD3.1/OD5), `logical-components` (LC1–LC3 packaged in one container image), `components` (shared PostgreSQL and gateway across units), and `functional-spec` (UC5 rate-limit config enforcement at the gateway layer).

---

## Open Questions

- **OQ-ID1**: When production is added, revisit managed PostgreSQL + multi-AZ (Q3/Q7 upgrade path) — the compose topology maps 1:1 to containers on a managed service
- **OQ-ID2**: Backup restore rehearsal cadence — schedule during operation phase
