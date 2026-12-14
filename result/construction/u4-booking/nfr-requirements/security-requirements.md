# Security Requirements — u4-booking (BookingUnit)

> **Unit**: u4-booking (U4 BookingUnit, `service`)
> **Upstream**: functional-spec.md, rules.md, requirements.md (NFR2), contract-summary.md (Contracts 1, 4, 7)
> **Answers**: nfr-requirements-questions.md

## Authentication

| ID | Requirement | Source |
|----|-------------|--------|
| NFR2.1 | Every endpoint in this unit requires a valid JWT (`Authorization: Bearer`); missing/invalid/expired/revoked/malformed tokens are rejected with HTTP 401 (RFC 7807) before any processing. Identity comes from `AuthServiceV1.validateToken` (Contract 1): userId + role (`employee` \| `admin`). | NFR2.1, BR1.1 |
| NFR2.1.a | Token validation runs on **every** request, including reads (`GET /bookings`, availability, config reads) — no anonymous path exists in this unit. | FR1.4 |

## Authorization

| ID | Requirement | Source |
|----|-------------|--------|
| NFR2.2 | Authorization is owner/admin based: booking detail and list are owner-scoped for employees, unrestricted for admins (BR5.1, BR5.2); cancellation is owner-before-start or admin-anytime (BR2.1, BR2.2); config writes are admin-only (BR4.2, BR4.3); an employee cross-user list filter gets HTTP 403. | NFR2.2 |
| NFR2.2.a | Authorization is enforced **in this unit** from the role the validated token carries — never inferred from request payload fields (`user_id` in a body or query is a filter, never an identity source). | BR5.1 |

## Data Protection

| ID | Requirement | Source |
|----|-------------|--------|
| NFR2.6 | All database access uses parameterized queries or an ORM — no SQL string concatenation, including the exclusion-constraint and idempotency lookups. | NFR2.6 |
| NFR2.5 | Errors return RFC 7807 Problem Details; no stack traces, SQL fragments, or internal identifiers reach clients (functional-spec Errors table). | NFR2.5 |
| NFR2.4 | Every booking create and cancel writes an audit event (user, room, time range, action, reason/canceller, idempotency key) **in the same DB transaction** (Contract 4); audit failure rolls the booking back. | NFR2.4, BR4.1 |
| SEC-u4.1 | Audit data is readable by admins only (FR6.3 — enforced by the AuditUnit's `GET /audit`; this unit never exposes audit rows on its own endpoints). | FR6.3 |
| SEC-u4.2 | The optional cancellation `reason` is stored immutable, max 500 chars, and is treated as user content: it is stored as-is, rendered only to owner/admin viewers, and never interpolated into SQL, logs at trace level, or HTML. | BR2.4 |

## Input Validation (system boundary)

| ID | Requirement | Source |
|----|-------------|--------|
| SEC-u4.3 | All request inputs are validated at the boundary before use: `roomId` (exists + active), time range (`start < end`, minute precision), `Idempotency-Key` (present, UUID), pagination (`page` ≥ 1, `pageSize` clamped to ≤ 100 per Q4), IANA timezone for config, holiday date/name for the calendar. | BR1.2, Q4, BR4.2, BR4.3 |
| SEC-u4.4 | Idempotency-key reuse with a **different** payload returns HTTP 409 (BR1.5) — the key binds to the stored booking's payload, preventing a mismatched replay from silently creating or mutating state. | BR1.5 |

## Infrastructure / Transport Security

| ID | Requirement | Source |
|----|-------------|--------|
| NFR2.7 | Security headers (CSP, HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy) are set at the middleware/proxy layer, not per-endpoint in this unit. | NFR2.7 |
| NFR2.3 | Rate limiting: 10 req/min/user on booking endpoints. This unit **stores and serves** the active rate-limit configuration (`GET /config/rate-limit`); enforcement happens at the gateway/auth middleware (BR4.4) — never inside this unit's request path. | NFR2.3, BR4.4 |

## Secrets and Credentials

- No secrets in code: DB credentials and the JWT verification material (signing key/secret or JWKS endpoint) come from environment variables or a secrets manager at deploy time (Construction guardrails; infrastructure-design owns the wiring).
- This unit holds no password material — login/refresh belong to the AuthUnit (Contract 1 boundary).

## Threat Considerations (pilot proportionate)

| Threat | Control in this unit |
|--------|---------------------|
| Double-booking race | Logic check + DB exclusion constraint (BR1.3); lost race → 409 + suggestions |
| Replay / duplicate booking | Idempotency key, permanent, payload-bound (BR1.5, SEC-u4.4) |
| Privilege escalation via payload | Role comes only from the validated token (NFR2.2.a) |
| SQL injection | Parameterized queries only (NFR2.6) |
| Information disclosure | RFC 7807 errors, no stack traces (NFR2.5); owner/admin scoping (BR5.2) |
| Unauthenticated write/READ | 401 on every endpoint (NFR2.1) |
| Abuse of booking endpoints | Gateway rate limiting fed by this unit's config (NFR2.3) |

## Compliance

- No regulated data classes are in scope for the pilot (booking metadata only: user ID, room, times). The audit trail (NFR2.4) is the compliance-relevant record; retention for bookings is indefinite (NFR4.1, reliability-requirements.md).
