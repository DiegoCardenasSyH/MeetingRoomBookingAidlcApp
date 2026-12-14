# Security Requirements — u1-auth (AuthUnit)

> **Stage**: NFR Requirements (Construction)
> **Unit**: u1-auth (AuthUnit)
> **Kind**: service
> **Derived from**: NFR Requirements Questions answers + Functional Spec + Rules + Requirements + Contract Summary

---

## Authentication Requirements

### SR1.1 — JWT Token Issuance
- **Algorithm**: HS256 (per BR1.1, Q1)
- **Secret**: 256-bit cryptographically random, stored in environment variable `AUTH_JWT_SECRET`
- **Access Token**: `sub` = `employee_id`, `role` ∈ {`employee`, `admin`}, expiry = now + 15 min (per BR1.2)
- **Refresh Token**: Separate HS256 token, bcrypt-hashed before storage (per BR1.4), expiry = 7 days
- **Issuance**: On successful login (UC1, UC2) and refresh (UC3)

### SR1.2 — Password Handling
- **Hashing**: bcrypt with cost factor 12 (per BR1.4, Q4)
- **Storage**: Only bcrypt hash persisted; plaintext never logged or stored
- **Verification**: Constant-time comparison via bcrypt library
- **Policy**: Minimum 8 characters, at least 1 uppercase, 1 lowercase, 1 digit, 1 special char (configurable)

### SR1.3 — Token Validation
- **Signature**: HS256 verification with same secret as issuance (per BR1.1)
- **Claims checked**: `exp` (expiry), `sub` (subject), `role` (authorization)
- **No revocation list**: Per BR1.5 — rely on short expiry (15 min) + refresh rotation (BR1.3)
- **Error responses**: Generic messages (no token structure leakage)
  - `INVALID_TOKEN`: Signature verification failed or malformed
  - `EXPIRED_TOKEN`: `exp` claim in past

### SR1.4 — Refresh Token Rotation
- **Rotation**: On each valid refresh (UC3), old token marked `Consumed`, new token issued (per BR1.3)
- **Reuse detection**: If consumed token presented again → reject, invalidate chain, force re-login
- **Storage**: Only bcrypt hash of refresh token stored; `rotated_from` chain for audit

---

## Authorization Requirements

### SR2.1 — Role-Based Access Control
- **Roles**: `employee`, `admin` (from User entity, per functional-spec)
- **Admin endpoints**: Require `role=admin` in token (UC2, UC5, Contract 5, 6)
- **Employee endpoints**: Require valid token with any role (UC1, UC3, UC4)
- **Enforcement**: At API Gateway / middleware layer; AuthUnit provides `validateToken` returning role

### SR2.2 — Resource Ownership
- **Booking cancellation**: Only booking owner (`userId` match) or admin (FR5.1, FR5.4)
- **Audit log access**: Admin only (FR6.3, Contract 6)
- **Rate limit config**: Admin only (US6.2, UC5, Contract 7)

---

## Data Protection Requirements

### SR3.1 — Data at Rest
- **Passwords**: bcrypt hash only (BR1.4)
- **Refresh tokens**: bcrypt hash only (BR1.4)
- **JWT secret**: Environment variable, not in code or config files
- **Database**: PostgreSQL with TLS (Q5); encryption at rest via managed service (e.g., RDS encryption)

### SR3.2 — Data in Transit
- **API**: HTTPS only (TLS 1.2+)
- **Database**: TLS connection (PostgreSQL `sslmode=require`)
- **Internal**: In-process calls (Contract 1, 5, 6) — no network exposure

### SR3.3 — Log Sanitization
- **Never log**: Passwords, refresh tokens (plaintext), JWT secrets
- **Log**: Employee ID, action type, timestamp, success/failure, IP (hashed)
- **Retention**: 90 days (Q4 answer)

---

## Threat Mitigation

### SR4.1 — Brute Force Protection
- **Lockout**: After 5 failed login attempts → lock for 15 minutes (Q6 answer)
- **Scope**: Per employee ID / email
- **Implementation**: Failed attempt counter in User entity or Redis; reset on success or lockout expiry
- **Rate limiting**: Complementary API Gateway rate limit (10 req/min/user on booking endpoints, NFR2.3)

### SR4.2 — Token Compromise
- **Short access token expiry**: 15 minutes (BR1.2) — limits exposure window
- **Refresh rotation**: Each use invalidates previous (BR1.3) — stolen refresh token usable once
- **No revocation list**: BR1.5 — accept residual risk; rotation + short expiry is mitigation

### SR4.3 — Injection Prevention
- **SQL**: Parameterized queries / ORM only (NFR2.6)
- **NoSQL**: Not applicable (PostgreSQL)
- **Command**: No shell commands from user input

### SR4.4 — Security Headers (NFR2.7)
- **CSP**: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'`
- **HSTS**: `max-age=31536000; includeSubDomains; preload`
- **X-Frame-Options**: `DENY`
- **X-Content-Type-Options**: `nosniff`
- **Referrer-Policy**: `strict-origin-when-cross-origin`
- **Applied at**: API Gateway / reverse proxy layer

---

## Compliance & Audit

### SR5.1 — Audit Logging
- **Events**: Login success/failure, refresh success/failure, token validation failure, lockout, config changes
- **Fields**: `employeeId`, `action`, `timestamp`, `success`, `ipHash`, `userAgent`
- **Retention**: 90 days (Q4 answer)
- **Access**: Admin only (FR6.3, Contract 6)

### SR5.2 — GDPR / Data Subject Rights
- **Right to erasure**: Delete User + RefreshToken records on request
- **Right to access**: Export user's auth data (login history, active sessions)
- **Data minimization**: Only store `employee_id`, `email`, `display_name`, `role`, `password_hash`, `refresh_token_hash`

---

## Traceability

| Req ID | Source NFR | Status | Target Ref |
|--------|------------|--------|------------|
| SR1.1 | NFR2.1 (auth required) | OK | BR1.1, BR1.2, Q1 |
| SR1.2 | NFR2.1, NFR2.6 | OK | BR1.4, Q4 |
| SR1.3 | NFR2.1, NFR2.5 (no stack traces) | OK | BR1.1, BR1.5 |
| SR1.4 | NFR2.1 | OK | BR1.3, Q3 |
| SR2.1 | NFR2.2 (authorization) | OK | Functional-spec UC2, UC5, Contract 5, 6 |
| SR2.2 | NFR2.2 | OK | FR5.1, FR5.4, FR6.3 |
| SR3.1 | NFR2.6 (param queries), NFR2.7 | OK | Q5, BR1.4 |
| SR3.2 | NFR2.6 | OK | Q5 (PostgreSQL TLS) |
| SR3.3 | NFR2.4 (audit logging) | OK | Q4 (90 days) |
| SR4.1 | NFR2.3 (rate limiting) | OK | Q6 (lockout), NFR2.3 (10 req/min) |
| SR4.2 | NFR2.1 | OK | BR1.2, BR1.3, BR1.5 |
| SR4.3 | NFR2.6 | OK | NFR2.6 |
| SR4.4 | NFR2.7 | OK | NFR2.7 |
| SR5.1 | NFR2.4 | OK | Q4 (90 days) |
| SR5.2 | — | OK | GDPR best practice |

---

## Open Questions

- **OQ-S1**: Exact password policy regex — to be configured at deploy
- **OQ-S2**: IP hashing algorithm for audit logs (SHA-256 with salt?) — decide in NFR Design
- **OQ-S3**: JWT secret rotation procedure (Q3: every 90 days) — how to rotate without downtime? Blue/green deploy with overlapping secrets
- **OQ-S4**: Lockout storage — in User table vs Redis (for multi-instance) — decide in NFR Design

---

## Completion

:bar_chart: **Security Requirements Complete — u1-auth**

**Summary**: 4 authentication requirements (JWT HS256, bcrypt, validation, rotation), 2 authorization (RBAC, ownership), 3 data protection (at rest, in transit, logs), 4 threat mitigations (brute force, token compromise, injection, headers), 2 compliance (audit, GDPR). Key drivers: Q1 (HS256), Q3 (90-day rotation), Q4 (90-day retention), Q5 (PostgreSQL), Q6 (lockout), Q7 (metrics+logs), BR1.1–1.6, NFR2.1–2.7.

**Review**: `aidlc/spaces/dev1/intents/261214-u1-auth/construction/u1-auth/nfr-requirements/security-requirements.md`