# Scalability Design — u1-auth (AuthUnit)

> **Stage**: NFR Design (Construction)
> **Unit**: u1-auth (AuthUnit)
> **Derived from**: scalability-requirements.md + tech-stack-decisions.md + NFR Design questions (Q1, Q3, Q5)

---

## Scaling Architecture

### SC1.1 — Stateless Horizontal Scaling

- **Design**: every AuthUnit replica is stateless — JWT verification is local (secret from env), the token validation cache is per-replica and rebuildable (CD1.1), lockout counters live in PostgreSQL (Q3), refresh tokens live in PostgreSQL
- **Adding capacity**: deploy more replicas behind the load balancer; no session affinity, no shared in-memory state
- **Shared resources**: PostgreSQL (single primary), `JWT_SECRETS` env config (identical across replicas — required for the Q2 rotation window to work)
- **Pilot**: 2 replicas (SL3.1); growth path adds replicas first, then DB capacity (SL3.2)

### SC1.2 — What Does NOT Scale Horizontally in v1

- bcrypt CPU (login burst): bounded per replica; mitigation is more replicas, not a queue (login is synchronous UX)
- PostgreSQL write path (refresh rotation, lockout updates): single primary; PgBouncer + read replicas deferred to 12-month horizon (SL2.2)

---

## Load Distribution

### SC2.1 — Traffic Profile vs Design

| Load driver | Pilot | Design answer |
|-------------|-------|---------------|
| Login burst (shift start) | 50/sec burst | bcrypt cost 12 ~100 ms → ~10 concurrent hash/sec/replica at 1 core; 2 replicas absorb burst; CPU alert (SL scaling triggers) |
| Token validation | 500/sec sustained | Cache hit path (CD1.1) removes DB from the hot path; JWT verify ~0.05 ms — no bottleneck |
| Refresh | 5/sec | Two-row TX per call; well inside pool budget |
| DB connections | 10/replica × 2 | Within PostgreSQL default max_connections; PgBouncer at 4+ replicas (OQ-C2 trigger from requirements) |

### SC2.2 — Caching Tiers

- **Tier 1 (per-replica LRU)**: validated token results, TTL 5 min (Q1) — absorbs the 10x validation traffic multiplier
- **Tier 2 (PostgreSQL)**: users (unique-indexed `employee_id`, `email`), refresh tokens (PK `token_hash`, FK `user_id`) — indexed for the access patterns above (SL2.2)
- **No distributed cache in v1**: Redis rejected in Q3 (new dependency); revisit only if validation cache hit ratio alert fires persistently (OB6.2 `AuthCacheHitRatioLow`)

---

## Data Partitioning Strategy

- **None in v1** — data volumes are tiny (SL3.3: ~2 GB at 12 months)
- **Prepared seams**: audit log partitioning by month is a schema-level change (90-day retention keeps 3 live partitions); refresh token cleanup job for expired/consumed rows keeps that table bounded
- **Growth path documented** in scalability-requirements.md SL1.2/SL2.2; no sharding design work ahead of need

---

## Capacity Thresholds & Auto-Scaling Rules

### SC3.1 — Thresholds (from SL scaling triggers)

| Metric | Warning | Critical | Action |
|--------|---------|----------|--------|
| Replica CPU | 60% | 80% | Add replica |
| DB pool usage | 70% | 90% | Add PgBouncer / raise pool cap |
| DB CPU | 60% | 80% | Read replica, query review |
| Validation cache hit ratio | < 80% for 5 min | — | Investigate TTL/invalidation; consider Redis |

### SC3.2 — Auto-scaling Policy

- **Workshop scope**: manual scaling via deployment config (no auto-scaler commitment in v1); thresholds above define when a human adds replicas
- If the deployment target offers HPA (Infra Design decision), CPU-based autoscale with the 60% warning threshold is the recommended rule

---

## Capacity Model Summary

| Horizon | Replicas | DB sizing | Caching |
|---------|----------|-----------|---------|
| Pilot (now) | 2 × 0.5 core / 256 MB | 1 primary, 10-conn pools | Per-replica LRU only |
| 12 months | 4 × 2 core / 1 GB | primary + read replica, PgBouncer | Redis option evaluated (Q3 revisit) |

---

## Traceability

| Design | Source Req | Source Q | Artifact |
|--------|-----------|----------|----------|
| SC1.1 | SL2.1 | Q3 | scalability-requirements.md |
| SC1.2 | SL4.2 | — | scalability-requirements.md |
| SC2.1 | SL1.1 | Q1, Q2 | scalability-requirements.md |
| SC2.2 | SL2.3 | Q1, Q3 | scalability-requirements.md |
| SC3.1 | SL scaling triggers | — | scalability-requirements.md |
| SC3.2 | SL3.1–3.2 | — | scalability-requirements.md |

---

## Open Questions

- **OQ-SC1**: HPA availability on the chosen deployment target — resolved in Infrastructure Design
- **OQ-SC2**: Redis introduction trigger (sustained cache hit < 80%) — revisit at Performance Validation
