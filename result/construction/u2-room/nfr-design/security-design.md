# Security Design — u2-room (RoomUnit)

> **Unit**: u2-room (RoomUnit, `service`) — Room catalog management
> **Consumes**: `nfr-requirements/security-requirements.md` (NFR2.8–NFR2.12), `nfr-requirements/tech-stack-decisions.md` (D-1), `functional-design/functional-spec.md` (WF2.1–WF2.6), `inception/contract-design/contract-summary.md` (Contracts 2, 5, 7), `nfr-design-questions.md` (Q2)
> **Stance**: u2-room inherits the monolith's baseline (bearer JWT, RFC 7807 errors, parameterized queries) and adds only what its own endpoints require. No new security machinery is introduced.

---

## Authentication (NFR2.8)

- Every room endpoint (`GET /rooms`, `GET /rooms/{roomId}`, `POST /rooms`, `PUT /rooms/{roomId}`, `DELETE /rooms/{roomId}`) requires a valid bearer JWT.
- **Validation mechanism (per Q2 answer A)**: the token is validated through `AuthServiceV1.validateToken` as a **plain synchronous in-process call** (Contract 5 mechanism; Contract 1's "5s timeout, no retries" wording is HTTP-client language that does not apply in-process). The design carries the *intent* of the Contract 1 wording — fail fast, no retry, no timeout wrapper — not its HTTP mechanism. An auth failure throws; the room handler maps the thrown `AuthError` to HTTP 401 with RFC 7807 ProblemDetails and no room data.
- Reworded requirement expression: NFR2.8/NFR3.3.1 mean "invalid/expired/revoked/malformed token → fail fast → 401", never "wrap the call in a deadline". If the auth implementation later becomes remote, that change is made in AuthUnit (Contract 5 owner), not in u2-room's handlers.

## Authorization (NFR2.9, NFR2.9.1)

- Role enforcement is **server-side, on the room handlers** (NFR2.9.1): after `validateToken` succeeds, the handler checks `AuthResult.role`; writes (`POST`/`PUT`/`DELETE /rooms`) require `admin`, otherwise HTTP 403 `"Admin access required"` (ProblemDetails). Reads are available to any authenticated employee or admin.
- Enforcement lives in the endpoint handlers of this unit — a valid employee token cannot create, update, or deactivate a room regardless of any client behaviour.
- The `requireAdmin` check is a pure function of the validated `AuthResult`; it never re-reads the token or calls auth again (one validation per request).

## Data protection (NFR2.10, NFR2.10.1)

- Room fields (name, capacity, location, status) are non-personal and public within the organization: no field-level encryption, no PII handling beyond the baseline. Standard database backups apply (reliability-design.md).
- **Secrets**: no credential, key, or secret is hardcoded in u2-room code or configuration. Database and JWT secrets arrive via environment variables / secrets manager through the monolith's existing configuration (D-1, Construction guardrail). Deactivated rooms are invisible to all clients (BR2.5) — that is the unit's data-exposure policy; no admin listing of deactivated rooms exists.

## Input validation at the boundary (NFR2.11, NFR2.11.1, NFR2.11.2)

- All room field validation happens at the system boundary, before any query: name required, non-empty after trim, ≤100 chars; location required, non-empty after trim, ≤200 chars; capacity integer 1–1000. Violations → HTTP 400 with the validation errors (AC2.3.2, ProblemDetails).
- **Injection defense**: all room- and bookings-table queries use parameterized queries through the shared ORM/driver (NFR2.11.1) — no SQL string concatenation anywhere in the unit, including the dynamic `ORDER BY name` (fixed column, not client-controlled).
- **Pagination bounds**: `page` ≥ 1 enforced at the boundary (non-numeric or `page < 1` falls back to defaults per WF2.1); `pageSize` clamped to 100 (NFR2.11.2). No request parameter can drive unbounded resource use.

## Error surface (NFR2.12)

- No stack traces reach clients. Every error response is RFC 7807 ProblemDetails (Contract 7 shape): `type`, `title`, `status`, `detail`, `instance`. Internal error detail goes to the structured log (observability-design.md, NFR-OBS-6), never to the response body.

## Threat model summary

| Threat | Design mitigation |
|--------|-------------------|
| Unauthenticated room enumeration | NFR2.8: 401 with ProblemDetails on every room endpoint |
| Employee modifying the catalog | NFR2.9/2.9.1: server-side role check on write handlers → 403 |
| Injection through name/location | Boundary validation (NFR2.11) + parameterized queries (NFR2.11.1) |
| Resource exhaustion via huge `pageSize` | Clamp to 100, page ≥ 1 (NFR2.11.2) |
| Information disclosure in errors | NFR2.12: ProblemDetails only; diagnostics to logs |
| Secret leakage | NFR2.10.1: env vars / secrets manager only |

Rate limiting (NFR2.3, 10 req/min/user) applies to booking endpoints only per requirements.md — no room-endpoint rate limiter at pilot scale.

## Compliance

- No regulatory classification applies to room rows (non-personal, internal). Deactivation visibility (BR2.5) is the exposure policy. Audit logging of room admin writes is not required by any upstream requirement in v1 (audit events cover bookings, Contract 4).
