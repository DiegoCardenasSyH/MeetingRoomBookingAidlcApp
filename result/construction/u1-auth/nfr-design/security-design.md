# Security Design — u1-auth (AuthUnit)

> **Stage**: NFR Design (Construction)
> **Unit**: u1-auth (AuthUnit)
> **Derived from**: security-requirements.md + tech-stack-decisions.md + NFR Design questions (Q2, Q3, Q4)

---

## Authentication Architecture

### SD1.1 — Token Issuance & Validation Design

- **Signer/Verifier**: `jose` v5+ with HS256 (BR1.1); secrets from the `JWT_SECRETS` env list (zod-validated, each ≥ 32 bytes, fail-fast at startup; `JWT_SECRETS[0]` signs)
- **Access token claims**: `sub` = employee_id, `role` ∈ {employee, admin}, `iat`, `exp` = now + 15 min (BR1.2), `iss`/`aud` validated on every check
- **Refresh token**: separate HS256 JWT, bcrypt-hashed before storage (BR1.4), TTL 7 days; rotation on every use (BR1.3) with `rotated_from` chain
- **Error taxonomy**: `INVALID_TOKEN` / `EXPIRED_TOKEN` / `MALFORMED_TOKEN` returned as generic messages (no structure leakage — NFR2.5). The contract's `REVOKED_TOKEN` variant is **never produced** by this design (BR1.5 — no revocation list); consumers must still handle it defensively as part of the AuthServiceV1 contract

### SD1.2 — JWT Secret Rotation (Q2: overlapping secrets window)

- **Config**: `JWT_SECRETS` list — `[current, previous]`; both accepted for verification; signing always uses `JWT_SECRETS[0]`
- **Window**: after a rotation deploy, the previous secret stays in the list for **7 days** (one refresh-token TTL): access tokens die within 15 min (BR1.2), but refresh tokens are 7-day JWTs still signed with the old secret and must stay verifiable until they expire or are rotated (BR1.3 rotation re-issues them under the new secret as users refresh)
- **Procedure (90-day, Q3 in requirements)**:
  1. Generate new 256-bit secret → deploy with `[new, old]`
  2. Wait 7 days (old-signed refresh tokens expire or are consumed by rotation)
  3. Deploy again with `[new]` — old secret retired
- **Consequence recorded**: removing a secret after the 7-day window is safe; removing it sooner forces re-login for users holding old-signed refresh tokens (accepted operational discipline, not a code path)
- **Emergency rotation** (RL4.2): deploy `[new, old]` immediately; accept the residual risk that old-signed refresh tokens remain verifiable up to 7 days, mitigated by BR1.3 rotation moving every active user to new-signed tokens on their next refresh
- **Never logged, never in config files** (SR3.1)

### SD1.3 — Password & Credential Handling

- bcrypt cost 12 via `@node-rs/bcrypt` (BR1.4, ADR2); constant-time verify
- Plaintext never persisted, never logged (SR3.3; log redaction enforced in pino redact paths)

---

## Authorization Architecture

### SD2.1 — RBAC Enforcement

- `validateToken` returns `{userId, role}`; callers (middleware in each unit's HTTP adapter) enforce endpoint role gates
- Admin endpoints (UC5, Contract 5/6): `role === 'admin'` else HTTP 403
- **AuthUnit enforces nothing on behalf of other units** — it is the source of identity/role truth; enforcement lives at each boundary (defense in depth: DB constraints and ownership checks back the middleware)

### SD2.2 — Account Lockout (Q3: PostgreSQL columns)

- **Storage**: `users.failed_login_attempts INT`, `users.locked_until TIMESTAMPTZ` — single source of truth across replicas (SL2.1 stateless replicas share one DB)
- **Flow**: failed verify → **atomic** `UPDATE users SET failed_login_attempts = failed_login_attempts + 1 WHERE employee_id = $1` (single-statement increment; no read-modify-write race across replicas) → 5 failures → `locked_until = now() + interval '15 minutes'` (Q6 in requirements) → reset on success or expiry
- **Cost**: one extra UPDATE per failed login; acceptable at pilot scale (PR2.2: 20 logins/sec worst case)
- **Clock basis**: DB `now()`, not app clocks (replica-safe)
- **Metrics**: `auth_lockout_total`, `auth_lockout_active` (OB2.1)

---

## Data Protection Design

### SD3.1 — Encryption

- **At rest**: only bcrypt hashes stored for passwords and refresh tokens (BR1.4); DB encryption at rest via managed PostgreSQL (SR3.1)
- **In transit**: HTTPS (TLS 1.2+) terminated at gateway; DB connection `sslmode=require` (SR3.2)
- **Secrets**: env vars only — `JWT_SECRETS`, `DATABASE_URL`; never in code, config files, or logs (SR3.1)

### SD3.2 — Input Validation

- All request bodies validated by Fastify schemas backed by Zod (TS1.2); unknown fields rejected
- SQL: parameterized queries via `pg` only (NFR2.6); no string concatenation anywhere in DB access

### SD3.3 — Audit Trail Design

- Auth audit events (`UserLogin`, `TokenRefresh`, `TokenValidationFailure`, `AccountLockout`, `ConfigChange`) written through the audit logger with 90-day retention (Q4)
- **Degraded mode (Q4: in-memory ring buffer)**: when audit persistence is unavailable, events buffer in a 1,000-entry in-memory ring; flush on recovery; when full, **oldest unflushed events are dropped** with a WARN log (once per minute) and the `auth_audit_dropped_total` counter incremented — the newest events are always kept
- **Rationale**: auth stays available during an audit outage (RL5.2 chose availability over fail-closed); residual risk accepted and monitored via `AuditLag` alert (RL6.2)
- Fields: `employeeId`, action, timestamp, result, `ipHash` (SHA-256 + salt), never plaintext secrets

---

## Security Verification Hooks

- Startup checks: secret length, bcrypt cost bounds (RL2.2/RL2.3 fail-fast)
- Log redaction tested in Build and Test (assert no secret values in emitted logs)
- Security headers (SR4.4) applied at gateway — verified in Infrastructure Design / deployment smoke tests

---

## Traceability

| Design | Source Req | Source Q | Artifact |
|--------|-----------|----------|----------|
| SD1.1 | SR1.1, SR1.3, SR1.4 | Q1 (HS256) | security-requirements.md |
| SD1.2 | SR4.2, RL4.2 | Q2, Q3 | security-requirements.md, reliability-requirements.md |
| SD1.3 | SR1.2 | — | security-requirements.md |
| SD2.1 | SR2.1, SR2.2 | — | security-requirements.md |
| SD2.2 | SR4.1 | Q3, Q6 | security-requirements.md |
| SD3.1 | SR3.1, SR3.2 | Q5 | security-requirements.md |
| SD3.2 | SR4.3 | — | security-requirements.md |
| SD3.3 | SR5.1, RL5.2 | Q4 | security-requirements.md, reliability-requirements.md |

---

## Open Questions

- **OQ-SD1**: IP-hash salt management (per-deploy env var) — operational detail for deployment pipeline
- **OQ-SD2**: GDPR erasure procedure mechanics (soft-delete vs purge of `users` row) — policy decision outside this Unit's build
