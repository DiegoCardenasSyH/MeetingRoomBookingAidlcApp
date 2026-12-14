# Performance Requirements — u1-auth (AuthUnit)

> **Stage**: NFR Requirements (Construction)
> **Unit**: u1-auth (AuthUnit)
> **Kind**: service
> **Derived from**: NFR Requirements Questions answers + Functional Spec + Rules + Requirements + Contract Summary

---

## Performance Targets

### PR1.1 — Token Validation Latency
- **Target**: p99 ≤ 10 ms for `AuthComponent.validateToken(token)` on protected endpoints
- **Rationale**: Q1 answer — low-latency target suitable for high-throughput auth validation; aligns with Contract 1 (AuthUnit → BookingUnit) 5s timeout budget
- **Measurement**: Histogram on `auth.token.validation.latency` (ms); p50, p95, p99 tracked
- **Applies to**: UC4 — Token validation (protected endpoints)

### PR1.2 — Login Response Time
- **Target**: p95 ≤ 200 ms for `POST /auth/login` (UC1, UC2)
- **Rationale**: Includes bcrypt password verification (cost factor 12), user lookup, JWT signing; fits within API gateway budget
- **Measurement**: Histogram on `auth.login.latency` (ms)

### PR1.3 — Token Refresh Response Time
- **Target**: p95 ≤ 150 ms for `POST /auth/refresh` (UC3)
- **Rationale**: Includes bcrypt hash comparison, token rotation, new JWT signing; lower than login as no password verification
- **Measurement**: Histogram on `auth.refresh.latency` (ms)

### PR1.4 — Rate Limit Config Update
- **Target**: p95 ≤ 100 ms for `PUT /config/rate-limit` (UC5)
- **Rationale**: Admin-only, low-frequency; simple config write
- **Measurement**: Histogram on `auth.config.update.latency` (ms)

---

## Throughput Requirements

### PR2.1 — Concurrent Authenticated Sessions
- **Target**: Support 50 concurrent authenticated sessions (pilot scale)
- **Rationale**: Q2 answer — matches NFR1.3 (50 concurrent users) from requirements
- **Implication**: Connection pool sizing, session store capacity, JWT validation cache

### PR2.2 — Login Throughput
- **Target**: 20 login requests/second sustained
- **Rationale**: 50 concurrent users with typical session duration; burst tolerance for shift start
- **Measurement**: Counter `auth.login.requests.total` with rate calculation

### PR2.3 — Token Validation Throughput
- **Target**: 500 validations/second sustained (10x concurrent sessions)
- **Rationale**: Each request to protected endpoints validates token; 50 users × ~10 req/min = ~8 req/sec baseline, 10x headroom
- **Measurement**: Counter `auth.token.validation.total` with rate calculation

---

## Resource Utilization

### PR3.1 — Memory Budget
- **Target**: ≤ 50 MB heap for AuthUnit in-process (excluding DB pool)
- **Rationale**: Single-process monolith deployment; JWT validation stateless, bcrypt stateless
- **Measurement**: Process RSS monitoring

### PR3.2 — Database Connection Pool
- **Target**: 10 connections (PostgreSQL) for AuthUnit
- **Rationale**: Q5 answer — PostgreSQL; 50 concurrent sessions with short-lived queries (lookup, insert refresh token); pool sized for peak concurrent DB operations
- **Measurement**: Pool usage metrics (`db.pool.active`, `db.pool.idle`)

### PR3.3 — CPU Budget
- **Target**: ≤ 5% CPU per core at 50 concurrent sessions
- **Rationale**: bcrypt is CPU-intensive (cost 12); token validation is HMAC-SHA256 (fast)
- **Measurement**: Process CPU utilization

---

## Latency Budgets (End-to-End)

| Operation | p50 | p95 | p99 | Budget Source |
|-----------|-----|-----|-----|---------------|
| `validateToken` | 2 ms | 5 ms | 10 ms | Q1 answer |
| `login` | 80 ms | 150 ms | 200 ms | Derived (bcrypt dominant) |
| `refresh` | 50 ms | 100 ms | 150 ms | Derived (bcrypt compare + rotation) |
| `rate-limit config` | 20 ms | 50 ms | 100 ms | Derived (simple write) |

---

## Scaling Triggers

| Metric | Warning Threshold | Critical Threshold | Action |
|--------|-------------------|-------------------|--------|
| `validateToken` p99 | 8 ms | 10 ms | Investigate GC, CPU contention |
| Login p95 | 150 ms | 200 ms | Check bcrypt cost, DB latency |
| DB pool usage | 70% | 90% | Increase pool, optimize queries |
| Memory | 40 MB | 50 MB | Profile allocations, check leaks |

---

## Traceability

| Req ID | Source NFR | Status | Target Ref |
|--------|------------|--------|------------|
| PR1.1 | NFR1.1 (availability query < 200ms — adapted for auth) | OK | Q1 (10 ms) |
| PR1.2 | NFR1.2 (booking creation < 500ms — adapted for login) | OK | Derived |
| PR1.3 | NFR1.2 | OK | Derived |
| PR1.4 | NFR1.2 | OK | Derived |
| PR2.1 | NFR1.3 (50 concurrent users) | OK | Q2 (50 sessions) |
| PR2.2 | NFR1.3 | OK | Derived |
| PR2.3 | NFR1.3 | OK | Derived |
| PR3.1 | — | OK | Derived |
| PR3.2 | — | OK | Q5 (PostgreSQL) |
| PR3.3 | — | OK | Derived |

---

## Benchmarks

### Required Benchmarks (CI Gate)
1. **Token validation**: 10,000 iterations, measure p50/p95/p99 — must meet PR1.1
2. **Login**: 1,000 iterations with bcrypt cost 12 — must meet PR1.2
3. **Refresh**: 1,000 iterations — must meet PR1.3
4. **Concurrent load**: 50 virtual users, 5 min sustained — must meet PR2.1, PR2.3

### Benchmark Environment
- Same PostgreSQL version as production
- Same bcrypt cost factor (12)
- JWT secret length 256 bits
- Single CPU core, 512 MB RAM limit (simulates container limit)

---

## Assumptions

- **ASM-P1**: Token validation is in-process (no network hop) — per Contract 1 sync in-process call
- **ASM-P2**: bcrypt cost factor = 12 (configurable, default per BR1.4)
- **ASM-P3**: JWT signing uses HS256 with 256-bit secret (per BR1.1)
- **ASM-P4**: Refresh token rotation (BR1.3) adds one bcrypt hash + one DB write per refresh
- **ASM-P5**: No token revocation list (BR1.5) — validation is signature + expiry only
- **ASM-P6**: No concurrent session limit (BR1.6) — no session tracking overhead

---

## Open Questions

- **OQ-P1**: Exact bcrypt cost factor for production (current: 12) — to be validated in Performance Validation stage
- **OQ-P2**: JWT secret rotation impact on validation latency — negligible expected, verify in NFR Design
- **OQ-P3**: Connection pool sizing under burst login (e.g., shift start 9 AM) — validate with load test

---

## Completion

:bar_chart: **Performance Requirements Complete — u1-auth**

**Summary**: 3 latency targets (PR1.1–1.3), 3 throughput targets (PR2.1–2.3), 3 resource budgets (PR3.1–3.3), scaling triggers, and benchmarks defined. Key driver: Q1 (10 ms token validation) and Q2 (50 concurrent sessions) aligned with NFR1.3.

**Review**: `aidlc/spaces/dev1/intents/261214-u1-auth/construction/u1-auth/nfr-requirements/performance-requirements.md`