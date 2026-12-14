# Infrastructure Specification — u5-audit (AuditUnit)

> **Unit**: U5 AuditUnit (`service`)
> **Upstream**: nfr-design/* (performance, security, scalability, reliability, observability, logical-components), components.md (AuditComponent), functional-spec.md, contract-summary.md (Contracts 4/6/7)
> **Confirmed answers**: infrastructure-design-questions.md Q1–Q7

## Deployment

| Facet | Choice | Rationale |
|-------|--------|-----------|
| Compute model | Docker containers (docker-compose) on a single VM/host — workshop-minimal; health probes and multi-replica handled manually (Q1) | The audit module ships inside the monolith image; one container for the monolith, one for PostgreSQL, one for the observability stack. Pilot scale (50 users) needs no orchestrator. |
| Networking topology | Single host: the monolith container publishes HTTPS on 443 (reverse proxy / TLS termination on the host); PostgreSQL and the log stack are host-internal only, not exposed | Only `GET /audit` (via the monolith) needs reachability; the database and logs stay private to the host (security-design.md NFR2.1/NFR2.3). |
| Storage strategy | Self-hosted PostgreSQL on the same compute host as a compose service, a named Docker volume for data persistence (Q2) | Same-host PostgreSQL is what makes the same-transaction audit insert possible at zero network cost; the volume survives container restarts. |
| Environments | Staging only — pilot workshop, no production environment yet (Q6) | Staging deploys on every merge to `main` per team practice; no production exists to gate. |
| IaC approach | Compose file (and DB init scripts) in the source repo — infrastructure is code, not console configuration | The compose topology, audit-scoped DB role, and privilege grants are reproducible from the repo; a container rebuild recreates the unit exactly. |
| Resource sizing | One small VM (2 vCPU / 4 GB class), monolith + PostgreSQL + log stack co-located; no dedicated audit resources (performance-design.md NFR1.3) | Audit consumes none of its own resources; it shares the monolith envelope. |

## Infrastructure Services

| Service | Role | Configuration | Notes |
|---------|------|---------------|-------|
| PostgreSQL (self-hosted, same host) | database | Single instance, one small database; storage encryption at the volume level; local scripts for logical backups (the team's job — Q2) | Audit-scoped DB role owns `audit_log` schema objects; application role holds INSERT/SELECT only on the audit table (BR1.4). Same-transaction insert (Contract 4) requires the shared database — satisfied by co-location. |
| Docker named volume | storage | Volume for the PostgreSQL data directory; volume snapshot as the backup mechanism | Point-in-time recovery is out of scope for the workshop; the volume snapshot plus logical dumps is the accepted backup posture (reliability-design.md). |
| Reverse proxy / TLS termination on host | load-balancer (ingress) | TLS termination, HTTPS only, forwards to the monolith container; no audit-specific routing — `/audit` is one path of the monolith | Transport encryption for the public surface (security-design.md Q4=A). |
| Docker logging driver (stdout) | log transport | Monolith logs to stdout/stderr; the compose logging config collects container logs into the log stack | Implements observability-design.md's structured JSON lines (Q5=B of NFR Design): no metrics registry, log lines only. |
| Self-hosted log/observability stack | log aggregation | Loki or equivalent collector + Grafana (or equivalent dashboards), co-located on the same host (Q3) | NFR4.1/4.2/4.3 alerts are log-derived metric filters routed by severity; see monitoring-design.md. |

## Shared Infrastructure

| Shared Resource | Owner Unit | Consumer Units | Access Boundary |
|-----------------|-----------|----------------|-----------------|
| PostgreSQL database (shared) | Monolith infrastructure (Infrastructure Design owns; this unit is not the owner) | All units (Auth, Room, Scheduling, Booking, Availability, Audit, Config) per components.md | Application DB role's privileges are per-table: INSERT/SELECT only on `audit_log` — no UPDATE, no DELETE (BR1.4); the audit-scoped role owns the audit schema objects and is not used by application code |
| Monolith connection pool | Monolith process | All units | No dedicated audit pool (Q6=A of NFR Design); the audit insert reuses the booking transaction's connection |
| Monolith container image + pipeline | Monolith build/deploy | All units, including the audit module | The audit unit ships inside the image; no separate artifact, pipeline, or deploy step (cicd-pipeline.md) |
| Self-hosted log/observability stack | Monolith infrastructure | All units' structured logs, including audit_write / audit_query lines | Log lines carry the agreed field names from observability-design.md; alert filters are monolith-wide with unit-labelled series |
| `.env` files per environment (Q5) | Deployment operator | Monolith (all units read env vars at startup) | Values managed outside the repo; no credentials in code or in the audit table — the reason field discipline (BR1.7) keeps admin reason text out of logs as well |

## Traceability

- performance-design.md NFR1.1–NFR1.3 → same-host PostgreSQL (zero network cost), shared pool, no dedicated audit resources.
- security-design.md NFR2.1–NFR2.4 → host-internal PostgreSQL, TLS-terminated ingress, audit-scoped role, INSERT/SELECT-only app role.
- scalability-design.md → single-host scale-up posture; the trigger table's responses (index extension, partitioning) are database operations, not infrastructure changes.
- reliability-design.md NFR3.1–NFR3.5 → same-host database + Docker volume + snapshot/logical-dump backup posture.
- observability-design.md NFR4.1–NFR4.3 → stdout logging driver + self-hosted log stack (monitoring-design.md).