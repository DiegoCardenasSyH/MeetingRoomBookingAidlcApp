# Scalability Requirements — u1-auth (AuthUnit)

> **Stage**: NFR Requirements (Construction)
> **Unit**: u1-auth (AuthUnit)
> **Kind**: service
> **Derived from**: NFR Requirements Questions answers + Functional Spec + Rules + Requirements + Contract Summary

---

## Load Projections

### SL1.1 — Pilot Scale (Current Target)
- **Concurrent authenticated sessions**: 50 (Q2 answer, matches NFR1.3)
- **Login requests**: 20/sec sustained, 50/sec burst (shift start)
- **Token validations**: 500/sec sustained (10x sessions for protected endpoints)
- **Refresh requests**: 5/sec sustained (15-min token expiry → 4/hr per session)
- **Database**: 10 connections (PostgreSQL pool)

### SL1.2 — Growth Projections
| Horizon | Concurrent Sessions | Login/sec | Validation/sec | DB Connections |
|---------|---------------------|-----------|----------------|----------------|
| 6 months | 200 | 80 | 2,000 | 25 |
| 12 months | 500 | 200 | 5,000 | 50 |
| 24 months | 1,000 | 400 | 10,000 | 100 |

### SL1.3 — Data Growth
- **Users**: ~100 (pilot) → 500 (6mo) → 2,000 (12mo) → 10,000 (24mo)
- **Refresh tokens**: 1 per active session (rotation creates new, marks old consumed)
- **Audit logs**: ~10 events/user/day → 1,000/day (pilot) → 50,000/day (12mo)
- **Retention**: 90 days (Q4) → ~90,000 audit rows (pilot) → 4.5M (12mo)

---

## Scaling Strategies

### SL2.1 — Horizontal Scaling (Stateless)
- **AuthUnit**: Stateless (JWT validation in-process, no session affinity)
- **Scaling**: Add replicas behind load balancer
- **Shared**: PostgreSQL (single writer), JWT secret (env var)
- **Limitation**: bcrypt CPU-bound → consider dedicated auth workers or async queue at scale

### SL2.2 — Database Scaling
- **Read replicas**: For user lookup (login, validation) — not needed at pilot scale
- **Connection pooling**: PgBouncer at 12mo+ (transaction pooling)
- **Partitioning**: Audit logs by month (90-day retention → 3 partitions)
- **Indexes**: `employee_id` (unique), `email` (unique), `refresh_token.token_hash` (PK), `refresh_token.user_id` (FK)

### SL2.3 — Caching Strategy
- **Token validation**: In-memory cache (LRU, TTL 5 min) for valid tokens → reduces DB hits for user lookup
- **User lookup**: Cache user by `employee_id`/`email` (TTL 10 min, invalidate on password change)
- **Rate limit config**: In-memory (single value, updated on admin change)
- **Cache invalidation**: On password change, lockout, role change

### SL2.4 — Async Processing (Future)
- **Audit logging**: Fire-and-forget to message queue (Kafka/RabbitMQ) at 12mo+
- **Metrics emission**: Batched to Prometheus Pushgateway or OpenTelemetry collector
- **Lockout cleanup**: Scheduled job to expire lockouts

---

## Capacity Planning

### SL3.1 — Compute Resources (Pilot)
| Component | CPU | Memory | Replicas |
|-----------|-----|--------|----------|
| AuthUnit (API) | 0.5 core | 256 MB | 2 |
| PostgreSQL | 1 core | 1 GB | 1 (primary) |
| PgBouncer | 0.1 core | 64 MB | 1 (optional) |

### SL3.2 — Compute Resources (12 Months)
| Component | CPU | Memory | Replicas |
|-----------|-----|--------|----------|
| AuthUnit (API) | 2 cores | 1 GB | 4 |
| PostgreSQL | 4 cores | 8 GB | 1 primary + 1 replica |
| PgBouncer | 0.5 core | 256 MB | 2 |
| Redis (cache/lockout) | 1 core | 2 GB | 1 cluster |

### SL3.3 — Storage (12 Months)
| Data | Size | Growth/mo |
|------|------|-----------|
| Users | 500 rows × ~500 B | ~250 KB |
| Refresh tokens | 2,000 rows × ~300 B | ~600 KB |
| Audit logs | 4.5M rows × ~400 B | ~1.8 GB |
| **Total** | **~2 GB** | **~150 MB/mo** |

---

## Concurrency Targets

### SL4.1 — Database Concurrency
- **Max concurrent transactions**: 10 (pool) → 50 (PgBouncer at scale)
- **Lock contention**: Minimal (user lookup by PK, refresh token by PK)
- **Hot rows**: None expected (user lookup distributed)

### SL4.2 — bcrypt Concurrency
- **Cost factor 12**: ~100 ms per hash on modern CPU
- **Parallelism**: Limited by CPU cores; 4 cores → ~40 hashes/sec
- **Bottleneck**: Login burst (shift start) → consider async queue or increase cost factor at scale

### SL4.3 — JWT Operations
- **Signing (HS256)**: ~0.1 ms per token (negligible)
- **Validation (HS256)**: ~0.05 ms per token (negligible)
- **No bottleneck** expected

---

## Scaling Triggers

| Metric | Warning | Critical | Action |
|--------|---------|----------|--------|
| CPU (AuthUnit) | 60% | 80% | Add replica, profile bcrypt |
| Memory (AuthUnit) | 70% | 85% | Check cache sizes, leaks |
| DB connections | 70% | 90% | Add PgBouncer, increase pool |
| DB CPU | 60% | 80% | Read replica, optimize queries |
| Lockout rate | 5/min | 20/min | Alert (possible attack) |
| Audit log lag | 1 min | 5 min | Check async pipeline |

---

## Traceability

| Req ID | Source NFR | Status | Target Ref |
|--------|------------|--------|------------|
| SL1.1 | NFR1.3 (50 concurrent users) | OK | Q2 (50 sessions) |
| SL1.2 | NFR1.3 (growth) | OK | Derived |
| SL1.3 | NFR4.1 (booking history retained) | OK | Q4 (90 days), NFR4.1 |
| SL2.1 | — | OK | Stateless design (Contract 1) |
| SL2.2 | — | OK | Q5 (PostgreSQL) |
| SL2.3 | — | OK | Derived (cache for validation) |
| SL2.4 | — | OK | Future (audit async) |
| SL3.1 | — | OK | Derived (pilot sizing) |
| SL3.2 | — | OK | Derived (growth sizing) |
| SL3.3 | — | OK | Derived (data growth) |
| SL4.1 | — | OK | Q5 (PostgreSQL) |
| SL4.2 | — | OK | BR1.4 (bcrypt) |
| SL4.3 | — | OK | BR1.1 (HS256) |

---

## Open Questions

- **OQ-C1**: When to introduce PgBouncer (connection pooling) — at 25 DB connections?
- **OQ-C2**: Redis for distributed lockout/cache at multi-replica — at 4+ replicas?
- **OQ-C3**: Async audit logging — at 10k events/day?
- **OQ-C4**: bcrypt cost factor adjustment at scale — reduce to 10 for higher throughput?
- **OQ-C5**: Token validation cache TTL tuning — 5 min default, adjust based on revocation needs?

---

## Completion

:bar_chart: **Scalability Requirements Complete — u1-auth**

**Summary**: Pilot scale (50 sessions) with growth projections to 1,000 sessions at 24 months. Horizontal scaling via stateless replicas, PostgreSQL with read replicas + PgBouncer at scale, in-memory caching for token validation/user lookup. Key bottleneck: bcrypt CPU at login burst. Key drivers: Q2 (50 sessions), Q5 (PostgreSQL), BR1.4 (bcrypt), NFR1.3.

**Review**: `aidlc/spaces/dev1/intents/261214-u1-auth/construction/u1-auth/nfr-requirements/scalability-requirements.md`