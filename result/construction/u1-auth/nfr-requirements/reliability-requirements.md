# Reliability Requirements — u1-auth (AuthUnit)

> **Stage**: NFR Requirements (Construction)
> **Unit**: u1-auth (AuthUnit)
> **Kind**: service
> **Derived from**: NFR Requirements Questions answers + Functional Spec + Rules + Requirements + Contract Summary

---

## Availability Targets

### RL1.1 — Service Availability
- **Target**: 99.9% uptime (monthly) for AuthUnit endpoints
- **Rationale**: Pilot scope; auth is on critical path for all protected endpoints
- **Measurement**: Synthetic monitoring on `/auth/login`, `/auth/refresh`, `/auth/validate` (internal)
- **Error budget**: 43 min/month downtime

### RL1.2 — Dependency Availability
| Dependency | Target | Mitigation |
|------------|--------|------------|
| PostgreSQL | 99.95% | Managed service (RDS/Cloud SQL), multi-AZ |
| API Gateway | 99.9% | Cloud provider SLA |
| JWT secret (env) | 100% | Config management, no runtime dependency |

### RL1.3 — Degraded Modes
- **DB read-only**: Login/refresh fail; token validation continues (in-process, no DB)
- **DB unavailable**: All auth operations fail; return 503 with retry-after
- **Cache unavailable**: Fallback to DB (graceful degradation)

---

## Fault Tolerance

### RL2.1 — Database Failures
- **Transient errors** (network blip, deadlock): Retry 3x with exponential backoff (10ms, 50ms, 200ms)
- **Connection pool exhaustion**: Return 503 immediately; alert on pool usage >90%
- **Unique constraint violation** (concurrent login): Return 409, client retries
- **Migration downtime**: Blue/green deploy; zero-downtime schema changes

### RL2.2 — bcrypt Failures
- **Hash/verify timeout**: 5s max (bcrypt cost 12 ~100ms); timeout → 500
- **Cost factor misconfiguration**: Validate at startup; fail fast if cost > 15

### RL2.3 — JWT Failures
- **Invalid secret**: Startup validation; fail fast if secret < 32 bytes
- **Clock skew**: Accept 30s leeway on `exp` claim (configurable)
- **Malformed token**: Return `MALFORMED_TOKEN` (401), no crash

### RL2.4 — Rate Limiting Failures
- **Config unavailable**: Default to 10 req/min (NFR2.3); log warning
- **Counter overflow**: Use 64-bit counters; reset on config change

---

## Data Durability

### RL3.1 — PostgreSQL Durability
- **Replication**: Synchronous (multi-AZ) for primary
- **Backups**: Daily automated snapshots, 30-day retention
- **Point-in-time recovery**: 5 min RPO (WAL archiving)
- **RTO**: < 30 min (managed service failover)

### RL3.2 — Auth Data Durability
- **Users**: Persisted on creation; never deleted (soft delete only)
- **Refresh tokens**: Persisted on issuance; marked consumed on rotation; never deleted (audit trail)
- **Audit logs**: 90-day retention (Q4); append-only; backed up with DB

### RL3.3 — In-Memory State
- **Token validation cache**: Rebuildable from DB (non-critical)
- **Rate limit config**: Single value, persisted in DB, cached in memory
- **Lockout counters**: In Redis (with TTL) or User table; recoverable

---

## Disaster Recovery

### RL4.1 — Recovery Objectives
| Scenario | RPO | RTO | Procedure |
|----------|-----|-----|-----------|
| DB primary failure | 0 (sync replication) | < 30 min | Auto failover to standby |
| Region outage | 5 min (WAL) | < 2 hr | Cross-region restore from snapshot |
| Data corruption | 24 hr (snapshot) | < 4 hr | Point-in-time recovery |
| JWT secret compromise | 0 | < 1 hr | Rotate secret, invalidate all tokens |

### RL4.2 — Token Compromise Recovery
- **Access tokens**: Expire in 15 min (BR1.2) — wait out
- **Refresh tokens**: Rotate on use (BR1.3) — stolen token usable once
- **Secret rotation**: Q3 (every 90 days) — blue/green with overlapping secrets
- **Emergency rotation**: New secret → issue new tokens → old secret valid for 15 min → revoke

---

## Graceful Degradation

### RL5.1 — Read-Only Mode
- **Trigger**: DB primary down, replica promoted read-only
- **Behavior**: Login/refresh return 503; token validation works (no DB)
- **Duration**: Until primary restored (typically < 30 min)

### RL5.2 — Reduced Functionality
- **No lockout**: If Redis/lockout store down → skip lockout, log warning
- **No audit logging**: If audit DB down → buffer in memory, flush on recovery (max 1000 events)
- **No rate limit config**: Use hardcoded default (10 req/min)

---

## Monitoring & Alerting (Reliability Signals)

### RL6.1 — Key SLIs
| SLI | Target | Window |
|-----|--------|--------|
| Login success rate | > 99.5% | 5 min |
| Token validation success rate | > 99.9% | 5 min |
| Refresh success rate | > 99.5% | 5 min |
| p99 latency (validate) | < 10 ms | 5 min |
| p99 latency (login) | < 200 ms | 5 min |

### RL6.2 — Alert Rules
| Alert | Condition | Severity | Action |
|-------|-----------|----------|--------|
| AuthDown | Login success rate < 99% for 2 min | Critical | Page on-call |
| ValidationDegraded | Validation p99 > 10 ms for 5 min | Warning | Investigate |
| DBPoolExhausted | Pool usage > 90% for 2 min | Warning | Scale pool |
| LockoutSpike | Lockouts > 20/min | Warning | Check for attack |
| AuditLag | Audit events not persisted > 5 min | Warning | Check pipeline |

---

## Traceability

| Req ID | Source NFR | Status | Target Ref |
|--------|------------|--------|------------|
| RL1.1 | NFR3.1 (zero data loss) | OK | Derived (99.9% pilot) |
| RL1.2 | NFR3.1 | OK | Q5 (PostgreSQL managed) |
| RL1.3 | NFR3.1 | OK | Stateless validation |
| RL2.1 | NFR3.2 (DB constraint) | OK | Q5, Contract 1 |
| RL2.2 | — | OK | BR1.4 (bcrypt) |
| RL2.3 | — | OK | BR1.1, BR1.2 (JWT) |
| RL2.4 | NFR2.3 (rate limiting) | OK | NFR2.3 |
| RL3.1 | NFR3.1, NFR4.1 | OK | Q5 (PostgreSQL) |
| RL3.2 | NFR3.1, NFR4.1 | OK | Q4 (90 days), BR1.3 |
| RL3.3 | — | OK | Derived |
| RL4.1 | NFR3.1 | OK | Q3 (90-day rotation), Q5 |
| RL4.2 | NFR2.1 | OK | BR1.2, BR1.3, Q3 |
| RL5.1 | NFR3.1 | OK | Contract 1 (in-process validation) |
| RL5.2 | — | OK | Derived |
| RL6.1 | — | OK | NFR1.1, NFR1.2 adapted |
| RL6.2 | — | OK | Derived |

---

## Open Questions

- **OQ-R1**: Exact RTO for region failover — depends on cloud provider, validate in NFR Design
- **OQ-R2**: Audit log buffering strategy — in-memory vs local disk vs sidecar
- **OQ-R3**: JWT secret rotation without downtime — overlapping secrets (old + new valid for 15 min)
- **OQ-R4**: bcrypt cost factor vs availability tradeoff — lower cost for higher throughput at scale?

---

## Completion

:bar_chart: **Reliability Requirements Complete — u1-auth**

**Summary**: 99.9% availability target with degraded modes (token validation works without DB). Fault tolerance via retries, timeouts, graceful degradation. Data durability via PostgreSQL synchronous replication, 90-day audit retention. DR: RPO 0 (sync), RTO < 30 min. Key drivers: NFR3.1 (zero data loss), NFR3.2 (DB constraint), Q3 (90-day rotation), Q4 (90-day retention), Q5 (PostgreSQL), BR1.1–1.6.

**Review**: `aidlc/spaces/dev1/intents/261214-u1-auth/construction/u1-auth/nfr-requirements/reliability-requirements.md`