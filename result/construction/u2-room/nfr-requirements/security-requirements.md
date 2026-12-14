# Security Requirements — u2-room (RoomUnit)

> **Unit**: u2-room (RoomUnit, `service`) — Room catalog management
> **Sources**: `rules.md` (BR2.1–BR2.9), `functional-spec.md` (WF2.1–WF2.6), `requirements.md` (NFR2, FR1.4, FR2.x), `contract-summary.md` (Contracts 2, 5, 7), `nfr-requirements-questions.md` (Q5)

---

## Authentication

- **NFR2.8** (derived from NFR2.1, BR2.1): Every room read (`GET /rooms`, `GET /rooms/{roomId}`) and every room write (`POST /rooms`, `PUT /rooms/{roomId}`, `DELETE /rooms/{roomId}`) requires a valid bearer JWT, validated through `AuthServiceV1.validateToken` (Contract 5 / Contract 1: 5s timeout, no retries, fail fast). Invalid, expired, revoked, or malformed tokens return HTTP 401 with RFC 7807 ProblemDetails and no room data.

## Authorization

- **NFR2.9** (derived from NFR2.2, BR2.2): Room writes require the admin role. A validated token whose role is not `admin` receives HTTP 403 (`"Admin access required"`, ProblemDetails); the operation is not performed. Room reads are available to any authenticated employee or admin.
- **NFR2.9.1**: Authorization is enforced on the endpoint handlers, not only in the client; a valid employee token cannot create, update, or deactivate a room.

## Data protection

- **NFR2.10** (Q5): Room data (name, capacity, location, status) is non-personal and public within the organization. No field-level encryption and no PII handling apply beyond the baseline; standard database backups apply (see `reliability-requirements.md`).
- **NFR2.10.1**: No secret, credential, or key is hardcoded in u2-room code or configuration; database and JWT secrets come from environment variables or a secrets manager (Construction guardrail).

## Input handling and API safety

- **NFR2.11** (derived from NFR2.6, BR2.7): All room field validation happens at the system boundary: name required, non-empty after trim, ≤100 chars; location required, non-empty after trim, ≤200 chars; capacity integer 1–1000. Violations return HTTP 400 with the validation errors (AC2.3.2).
- **NFR2.11.1** (derived from NFR2.6): All room and bookings-table queries use parameterized queries / ORM — no SQL string concatenation.
- **NFR2.11.2**: Pagination inputs are bounded at the boundary: `page` ≥ 1 (non-numeric or `page < 1` falls back to defaults per WF2.1), `pageSize` clamped to 100 (Q2) — no unbounded resource use from request parameters.
- **NFR2.12** (derived from NFR2.5): No stack traces are exposed to clients; error responses are RFC 7807 ProblemDetails (Contract 7 shape).

## Threat considerations

| Threat | Mitigation (requirement) |
|--------|--------------------------|
| Unauthenticated room enumeration | NFR2.8 (401 on all room endpoints) |
| Employee modifying the catalog | NFR2.9 / NFR2.9.1 (admin-only writes, server-enforced) |
| Injection through name/location fields | NFR2.11.1 (parameterized queries), NFR2.11 (input validation) |
| Resource exhaustion via huge `pageSize` | NFR2.11.2 (clamp to 100) |
| Information disclosure in errors | NFR2.12 (ProblemDetails only) |

Rate limiting (NFR2.3, 10 req/min/user) applies to booking endpoints only per requirements.md; room endpoints carry no separate rate-limit requirement at pilot scale.

## Compliance

- No regulatory data classification applies to room rows (non-personal, internal to the org). Deactivated rooms are invisible to all clients (BR2.5), which is the data-exposure policy for this unit.
