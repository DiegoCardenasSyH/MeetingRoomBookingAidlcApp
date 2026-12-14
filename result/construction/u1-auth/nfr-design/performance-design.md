# Performance Design — u1-auth (AuthUnit)

> **Stage**: NFR Design (Construction)
> **Unit**: u1-auth (AuthUnit)
> **Derived from**: performance-requirements.md + tech-stack-decisions.md + NFR Design questions (Q1)

---

## Caching Architecture

### CD1.1 — Token Validation Cache (Q1: LRU, TTL 5 min)

- **Design**: In-process LRU cache keyed by token hash, storing the validated `{userId, role, exp}` result. This is the **only** cache in v1: the SL2.3 user-lookup cache idea is deliberately dropped — validation results are cached (covering the lookup), login hits the DB once per attempt anyway, and a second cache adds invalidation complexity with no measured need at pilot scale
- **TTL**: 5 minutes — bounded staleness window for role changes (a revoked/changed role is honoured within 5 min)
- **Eviction**: LRU with max 1,000 entries (well above 50 concurrent sessions pilot; bounded memory)
- **Invalidation**: Entry expires by TTL; no active invalidation channel (BR1.5 — no revocation list); password change / lockout does not invalidate access tokens (15-min expiry bounds exposure)
- **Hit path**: cache hit → skip DB user re-check; JWT signature + expiry still verified locally every call (never skipped)
- **Miss path**: verify JWT → user lookup by `employee_id` → populate cache
- **Blast radius**: cache is per-replica, rebuildable from DB (RL3.3); loss degrades latency only, never correctness

### CD1.2 — Connection Pooling

- **pg.Pool** sized 10 (PR3.2); short-lived queries only (user lookup, refresh token insert/update)
- **Pool exhaustion**: return HTTP 503 immediately (RL2.1); no request queuing at the pool
- **Metrics**: `db.pool.active` / `db.pool.idle` gauges (OB2.1) drive scaling triggers (PR scaling table)

---

## Optimization Strategies

### CD2.1 — Token Validation Fast Path (PR1.1: p99 ≤ 10 ms)

1. Extract Bearer token from header
2. Verify HS256 signature locally with `jose` (Web Crypto, ~0.05 ms)
3. Check `exp` claim with 30 s leeway (RL2.3)
4. Cache lookup by token hash → hit: return `{userId, role}` (no DB, no bcrypt)
5. Miss: user lookup (indexed PK) → populate cache
- **Budget allocation**: JWT verify ≤ 1 ms, cache lookup ≤ 0.5 ms, DB fallback ≤ 5 ms (indexed), serialization ≤ 1 ms

### CD2.2 — Login Path (PR1.2: p95 ≤ 200 ms)

- bcrypt cost 12 dominates (~100 ms); DB lookup indexed (~5 ms); JWT signing ~0.1 ms
- **No caching of password verification** (secret-dependent, one-time)
- Lockout check is a read on the same `users` row as credential fetch — single query
- Refresh token insert is one additional write in the same transaction

### CD2.3 — Refresh Path (PR1.3: p95 ≤ 150 ms)

- bcrypt compare of presented token against stored hash (~100 ms) dominates
- Rotation is two writes (mark consumed, insert new) in one transaction
- No cache: refresh tokens are single-use (BR1.3), cache would be misleading

### CD2.4 — Async Boundaries

- Audit events and metrics emission are non-blocking (fire-then-buffer; see reliability-design)
- No async queues for auth-critical paths in v1 (latency budget too tight to justify)

---

## Resource Budgets

| Resource | Budget | Enforcement |
|----------|--------|-------------|
| Heap (AuthUnit) | ≤ 50 MB (PR3.1) | Cache bounded at 1,000 entries; no unbounded buffers |
| DB pool | 10 connections (PR3.2) | Pool cap; 503 on exhaustion |
| CPU per core | ≤ 5% at 50 sessions (PR3.3) | bcrypt off critical-path concurrency limits; monitored via OB2.1 |
| bcrypt concurrency | Unbounded but cost-12-bounded | Profile under load test (OQ-P3 from requirements) |

---

## Performance Verification Hooks

- Benchmarks from performance-requirements.md (validation 10k iters, login 1k iters, 50-VU sustained) run in Build and Test
- Histogram buckets from observability-requirements.md OB2.2 instrument every target
- Scaling triggers (PR scaling table) map 1:1 to OB6.x alerts

---

## Traceability

| Design | Source Req | Source Q | Artifact |
|--------|-----------|----------|----------|
| CD1.1 | PR2.3, SL2.3 | Q1 | performance-requirements.md, scalability-requirements.md |
| CD1.2 | PR3.2 | Q5 (PostgreSQL) | performance-requirements.md |
| CD2.1 | PR1.1 | Q1 | performance-requirements.md |
| CD2.2 | PR1.2, SR1.2 | — | performance-requirements.md, security-requirements.md |
| CD2.3 | PR1.3, SR1.4 | — | performance-requirements.md, security-requirements.md |
| CD2.4 | RL5.2, OB3.x | Q4 | reliability-requirements.md, observability-requirements.md |

---

## Open Questions

- **OQ-PD1**: Cache eviction under burst (shift start) — LRU sizing verified in Performance Validation stage
