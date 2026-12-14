# Reliability Design — u1-auth (AuthUnit)

> **Stage**: NFR Design (Construction)
> **Unit**: u1-auth (AuthUnit)
> **Derived from**: reliability-requirements.md + tech-stack-decisions.md + NFR Design questions (Q2, Q4, Q6)

---

## Resilience Patterns

### RD1.1 — Retry Policy (per boundary)

| Boundary | Retries | Backoff | Rationale |
|----------|---------|---------|-----------|
| DB transient errors (connection blip, deadlock) | 3 | 10/50/200 ms exponential | RL2.1; short-lived queries make retries cheap |
| DB pool exhaustion | 0 — 503 immediately | — | Queuing compounds collapse; fail fast (CD1.2) |
| bcrypt operations | 0 | — | CPU-bound, deterministic; retry adds latency with no recovery value |
| JWT verification | 0 | — | Local, deterministic; failure is a client error not an infra fault |

- All retries bounded and budgeted so login stays inside PR1.2 (200 ms) — worst retry path adds ≤ 260 ms, accepted as exceptional (alerted via latency histograms)

### RD1.2 — Timeouts

- DB queries: 5 s hard cap (Contract 1 aligns caller budgets with 5 s)
- bcrypt verify: capped by cost factor (cost 12 ≈ 100 ms); no additional timeout needed but startup validation refuses cost > 15 (RL2.2)
- Health checks (RD1.4): 1 s timeout per probe dependency

### RD1.3 — Failure Isolation (Q7: three internal components)

- **TokenService** (pure JWT sign/verify): cannot fail on DB/infra faults — keeps validation alive through DB outages (RL1.3 degraded mode)
- **CredentialService** (bcrypt, lockout, user lookup): DB-dependent; failure degrades login/refresh only
- **TokenStore** (refresh token persistence): DB-dependent; failure degrades refresh only — login and validation continue
- **Blast radius mapping**: DB down → validation OK (cache/verify local), login/refresh 503; cache cold → validation slower but correct

### RD1.4 — Health Checks (Q6: liveness + readiness)

- `GET /health/live` — process up, no dependency checks (K8s liveness; never fails on DB)
- `GET /health/ready` — checks a trivial DB round-trip (`SELECT 1`) with 1 s timeout; fails → replica removed from rotation
- Both unauthenticated, excluded from rate limiting, cheap enough for 10 s probe intervals

---

## Graceful Degradation

### RD2.1 — Degraded Modes (from RL1.3/RL5.x, made concrete)

| Scenario | Login | Refresh | Token validation | Audit events | Lockout |
|----------|-------|---------|------------------|--------------|---------|
| DB primary down | 503 | 503 | **works** (JWT local + cache) | buffered (Q4) | frozen (last state) |
| DB read-only (failover window) | 503 (writes fail) | 503 | works | buffered | frozen |
| Cache cold/lost | unaffected | unaffected | works (DB fallback) | unaffected | unaffected |
| Audit store unavailable | works | works | works | ring buffer, drop > 1,000 (Q4) | works |
| Rate-limit config unreadable | works (default 10 req/min) | works | works | — | works |

### RD2.2 — Audit Buffer Mechanics (Q4)

- In-memory 1,000-entry ring; single-writer flush task drains to persistence on recovery
- Overflow: oldest unflushed events dropped, `auth_audit_dropped_total` counter increments, WARN logged once per minute (not per event)- **Accepted risk**: events lost under long outages are not recoverable; the drop counter is the audit of the audit

### RD2.3 — Clock Skew & Token Edge Handling

- `exp` verified with 30 s leeway (RL2.3) so minor replica clock drift cannot flaps sessions
- Malformed tokens → `MALFORMED_TOKEN` 401, never a 500 (client fault is not a server error)

---

## Failover & Recovery

### RD3.1 — DR Objectives (from RL4.1, made concrete)

| Scenario | RPO | RTO | Mechanism |
|----------|-----|-----|-----------|
| DB primary failure | 0 (sync replication) | < 30 min | Managed-service auto failover (SL3.1) |
| Region outage | ≤ 5 min (WAL) | < 2 hr | Cross-region restore |
| Data corruption | ≤ 24 hr | < 4 hr | PITR from snapshots |
| JWT secret compromise | 0 | < 1 hr | Q2 rotation: deploy `[new, old]`, keep old verifiable 7 days (SD1.2), retire after |

### RD3.2 — Token Compromise Recovery (Q2 makes RL4.2 operational)

- Stolen access token: valid ≤ 15 min (BR1.2); no revocation list (BR1.5) — accepted, bounded exposure
- Stolen refresh token: single-use (BR1.3 rotation); reuse of consumed token → reject and force re-login
- Secret compromise: emergency rotation per SD1.2 procedure; old secret stays verifiable up to 7 days (residual risk accepted, mitigated by rotation-on-use moving users to new-signed refresh tokens); compromised secret never signs again from the first deploy

### RD3.3 — Backup Strategy

- Managed PostgreSQL: daily snapshots (30-day retention) + WAL archiving (5-min RPO) — RL3.1
- Auth data is entirely in that DB (users, refresh tokens, lockout state); in-memory state (cache, audit buffer) is deliberately rebuildable/lossy (RL3.3)

---

## Reliability Verification Hooks

- Startup fail-fast checks (secret length, bcrypt cost bounds, DB reachable) — RD1.2, RL2.2/2.3
- Degraded-mode tests in Build and Test: validation-without-DB, audit-buffer overflow, pool exhaustion 503
- Probe endpoints exercised in deployment smoke tests (operation phase guardrail: every deployment defines a health check)

---

## Traceability

| Design | Source Req | Source Q | Artifact |
|--------|-----------|----------|----------|
| RD1.1 | RL2.1 | — | reliability-requirements.md |
| RD1.2 | RL2.2, RL2.3 | — | reliability-requirements.md |
| RD1.3 | RL1.3, RL5.1 | Q7 | reliability-requirements.md, tech-stack decision Q7 |
| RD1.4 | RL1.1 | Q6 | reliability-requirements.md |
| RD2.1 | RL1.3, RL5.1–5.2 | — | reliability-requirements.md |
| RD2.2 | RL5.2 | Q4 | reliability-requirements.md |
| RD2.3 | RL2.3 | — | reliability-requirements.md |
| RD3.1 | RL4.1 | — | reliability-requirements.md |
| RD3.2 | RL4.2 | Q2 | reliability-requirements.md |
| RD3.3 | RL3.1–3.3 | — | reliability-requirements.md |

---

## Open Questions

- **OQ-RD1**: Cross-region DR for a workshop deployment — likely "not in v1"; confirm in Infrastructure Design
- **OQ-RD2**: Audit buffer flush cadence under normal operation (immediate vs batched 5 s) — tune in Build and Test
