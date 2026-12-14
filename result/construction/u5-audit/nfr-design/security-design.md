# Security Design — u5-audit (AuditUnit)

> **Unit**: U5 AuditUnit (`service`)
> **Upstream**: security-requirements.md (NFR2.1–NFR2.9), performance-requirements.md, reliability-requirements.md, observability-requirements.md, tech-stack-decisions.md, functional-spec.md, contract-summary.md (Contracts 4/6/7)
> **Confirmed answers**: nfr-design-questions.md Q4 (A), nfr-requirements-questions.md Q2 (A)

## Authentication Design (NFR2.1)

`GET /audit` is the unit's only HTTP surface. Every request must carry
`Authorization: Bearer <JWT>`; validation goes through the shared `AuthServiceV1.validateToken`
(Contract 6). The audit module keeps no token parsing of its own:

- Invalid, expired, revoked, or malformed tokens → HTTP 401 RFC 7807 problem detail
  (`type: https://api.example.com/errors/unauthorized`), generic `detail` (NFR2.8).
- The 5s timeout / no-retry rules of Contract 6 are inherited: an in-process call, the context
  deadline is the caller's; a validation failure fails the request, never the audit data.

## Authorization Design (NFR2.2, NFR2.3)

- **Read**: role must be `admin` (BR1.5, AC5.3.3). An authenticated `role = employee` token →
  HTTP 403 Forbidden problem detail. The check is a single predicate on the `AuthResult` role
  field; no scopes exist below admin.
- **Write**: `AuditServiceV1.logEvent` (Contract 4) is internal-only — it is an in-process call
  from BookingUnit inside the booking transaction. It is never routed over HTTP, never exported
  by the module's public surface, and has no HTTP handler anywhere in the unit. This is the
  defense for the "no external audit write" boundary: the write path is not addressable, only
  injectable.

## Data Protection (NFR2.4–NFR2.6, Q4=A)

- **Immutability at the database level** is the core control (BR1.4): the application DB role
  holds `INSERT` + `SELECT` only on `audit_log`; `UPDATE` and `DELETE` are not granted. The
  audit-scoped role owns the table, indexes, and constraints and is not used by application
  code. A compromised application process cannot rewrite or erase history.
- **No audit-specific encryption** (Q4=A): the module inherits the monolith's transport
  encryption (TLS on the public surface) and the shared database's storage encryption from
  Infrastructure Design. The only free-text field is the admin cancellation `reason`; it needs
  no column-level protection because the log's entire audience is admins (BR1.5). Column-level
  encryption was rejected because it would forfeit SQL searchability of `reason` while its
  threat (direct backup read) is the monolith's storage control to answer.
- **Indefinite retention** (BR1.8): no purge, archive, or deletion job exists; there is no
  retention-deletion surface to protect (NFR2.6).

## Input Handling & Error Surface (NFR2.7, NFR2.8)

- Every query parameter is validated and every query is parameterized — no string-built SQL
  anywhere in the module:
  - `action` ∈ {`BookingCreated`, `BookingCancelled`} → else 400;
  - `page`, `pageSize` numeric, positive → else 400;
  - `startDate`/`endDate` ISO date → else 400.
- Filters combine additively (AND) per BR2.2; validation happens before any database call.
- Error responses are RFC 7807 problem details with generic `detail` text; stack traces and
  driver error text go to the structured application logs only (NFR2.8).

## Threat Model Summary

| Threat | Control | Residual |
|--------|---------|----------|
| Booking without an audit row | Same-transaction insert; failure rolls the booking back (BR1.3) | none |
| Application rewriting history | `INSERT`/`SELECT`-only app role (BR1.4) | none |
| Privileged out-of-band DB modification | Accepted by requirement (NFR2.5, Q2=A) — no hash chain in this release | documented, accepted |
| Employee reading the log | Admin-only role check (NFR2.2) | none |
| SQL injection via filters | Parameterized queries, value validation (NFR2.7) | none |
| Cancellation `reason` exposure | Not additionally logged at application level (BR1.7) — lives only in the audit row | admin-only audience |

## Audit Logging of the Audit Module Itself

The module's own security events (401s, 403s, 400s on `/audit`) are emitted as structured log
lines (observability-design.md); they are not written into the audit table — the table records
booking lifecycle events only (BR1.1–BR1.2), and the module's enforcement actions are the
monolith's normal security log.

## Traceability

- NFR2.1 → `AuthServiceV1.validateToken` on the single HTTP surface, 401 handling.
- NFR2.2 → admin-only role predicate, 403 handling.
- NFR2.3 → write path is in-process only, not exported over HTTP.
- NFR2.4 → `INSERT`/`SELECT`-only application role; audit-scoped owner role.
- NFR2.5 → accepted residual (no hash chain) per confirmed requirement.
- NFR2.6 → indefinite retention, no deletion path to protect.
- NFR2.7 → parameterized-only access, strict parameter validation.
- NFR2.8 → RFC 7807 with generic detail; internals to logs.