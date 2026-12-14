# Security Design — u4-booking (BookingUnit)

> **Unit**: u4-booking (U4 BookingUnit, `service`)
> **Upstream**: security-requirements.md, performance-requirements.md, scalability-requirements.md, reliability-requirements.md, observability-requirements.md, tech-stack-decisions.md, functional-spec.md, contract-summary.md
> **Answers**: nfr-design-questions.md (Q1 delegate validation, Q2 gateway rate-limit headers)

## Authentication Architecture (NFR2.1, Q1)

- **Single validation mechanism**: every request in this unit is authenticated by calling `AuthServiceV1.validateToken(token)` (Contract 1, in-process). This unit **never parses, decodes, or verifies a JWT itself**, and no JWT library appears in this unit's dependencies. There is exactly one validation semantic in the system (AuthUnit owns it).
- **No anonymous path** (NFR2.1.a): the auth middleware runs on the router for all mounted endpoints — `GET /rooms/availability`, all `/bookings` routes, and all `/config/*` routes — before any handler executes.
- **Failure semantics (fail-closed, REL-u4.5)**:

  | `AuthServiceV1` result | Response |
  |---|---|
  | `{ success: false, error: * }` (invalid/expired/revoked/malformed) | HTTP 401, RFC 7807 `unauthorized` |
  | Timeout or thrown error (Contract 1: 5 s hard timeout, no retry) | HTTP 503-class, RFC 7807 — never an unauthenticated fallback |

- The 5 s Contract 1 deadline is enforced as a race against the in-process call's promise (tech-stack-decisions.md D4).

## Authorization Architecture (NFR2.2)

- **Identity comes only from the validated token** (NFR2.2.a): `userId` and `role` (`employee` | `admin`) are taken exclusively from the `AuthResult`. A `user_id` in a body or query parameter is a **filter**, never an identity source — an employee passing someone else's `user_id` as a list filter receives HTTP 403, not their data.
- Enforcement lives in the handlers/middleware of this unit, keyed to the functional-spec rules:

  | Operation | Rule |
  |---|---|
  | `GET /bookings` | owner-scoped for employees; admins see all; employee cross-user filter → 403 (BR5.1) |
  | `GET /bookings/{id}` | owner or admin, else 403/404 (BR5.2) |
  | `DELETE /bookings/{id}` | owner before `start_time`, admin anytime; owner after start → 409 (BR2.1, BR2.2) |
  | `PUT /config/business-hours`, holiday CRUD, rate-limit update | admin only, else 403 (BR4.2, BR4.3) |

## Audit Logging (NFR2.4, Contract 4)

- Every booking create and cancel calls `AuditServiceV1.logEvent(...)` **inside the same DB transaction** as the booking mutation (BR4.1). An audit failure rolls the booking back — the write path is fail-closed; no degraded mode exists for booking writes.
- The audit event carries user, room, time range, action, reason/canceller, and the idempotency key (creates), per Contract 4.
- This unit never exposes audit rows on its own endpoints (SEC-u4.1) — reading audit is the AuditUnit's admin-only `GET /audit`.

## Data Protection

- **Parameterized SQL only** (NFR2.6): all access via `pg` parameterized queries — the exclusion-constraint insert, idempotency lookups, and config reads included. No string-concatenated SQL anywhere; the small query set is hand-written and reviewed for this.
- **RFC 7807 errors** (NFR2.5): the error middleware maps every failure to the Problem Details table in functional-spec.md; no stack traces, SQL fragments, or internal identifiers reach clients.
- **Cancellation reason is user content** (SEC-u4.2): stored as-is, immutable after write, max 500 chars (validated at the boundary); rendered only to owner/admin viewers of the booking; never interpolated into SQL, never logged beyond present/absent, never interpolated into HTML.

## Input Validation at the Boundary (SEC-u4.3)

Validated before any business logic runs:

| Input | Rule |
|---|---|
| `roomId` | exists and is active (unknown/inactive → 404) |
| Time range | `start < end`, minute precision → else 400 INVALID_RANGE |
| `Idempotency-Key` | present, UUID format → else 400 |
| `page` / `pageSize` | `page` ≥ 1; `pageSize` clamped to ≤ 100, effective size reported (Q4 upstream) |
| Config timezone | valid IANA zone → else 400 |
| Holiday entry | valid date, non-empty name → else 400 |

- **Idempotency-key misuse** (SEC-u4.4, BR1.5): a key bound to a stored booking with a **different** payload returns HTTP 409 — a mismatched replay can never silently create or mutate state.

## Transport and Header Security (NFR2.7, NFR2.3, Q2)

- **Security headers** (CSP, HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy) are set at the middleware/proxy layer, not per-endpoint in this unit.
- **Rate limiting**: this unit **stores and serves** the active rate-limit configuration (`GET /config/rate-limit`); enforcement and the `X-RateLimit-*` headers and 429 responses live at the gateway/auth middleware (BR4.4, Q2). This unit's request path contains **no rate-limit logic** — its endpoints assume the gateway already ran.

## Secrets Management

- No secrets in code or config files: DB credentials and the JWT verification material (signing key/secret or JWKS) come from environment variables or a secrets manager at deploy time; the wiring is infrastructure-design's.
- This unit holds no password material — login/refresh are the AuthUnit's boundary (Contract 1).

## Threat Controls Summary (pilot-proportionate)

| Threat | Control |
|---|---|
| Double-booking race | Kernel check + DB exclusion constraint (BR1.3); lost race → 409 + suggestions |
| Replay / duplicate booking | Permanent payload-bound idempotency key (BR1.5, SEC-u4.4) |
| Privilege escalation via payload | Role from validated token only (NFR2.2.a) |
| SQL injection | Parameterized queries only (NFR2.6) |
| Information disclosure | RFC 7807 errors, owner/admin scoping (NFR2.5, BR5.2) |
| Unauthenticated access | 401 on every endpoint (NFR2.1) |
| Abuse of booking endpoints | Gateway rate limiting fed by this unit's config (NFR2.3) |

## Compliance

- No regulated data classes in scope for the pilot (booking metadata only). The same-transaction audit trail (NFR2.4) is the compliance-relevant record; bookings are retained indefinitely (NFR4.1).
