# Reliability Design — u2-room (RoomUnit)

> **Unit**: u2-room (RoomUnit, `service`) — Room catalog management
> **Consumes**: `nfr-requirements/reliability-requirements.md` (NFR3.3–NFR3.5, NFR4.2), `nfr-requirements/tech-stack-decisions.md` (D-1), `functional-design/functional-spec.md` (WF2.3–WF2.6), `inception/contract-design/contract-summary.md` (Contracts 2, 5), `nfr-design-questions.md` (Q2)
> **Stance**: reliability is mostly the shared monolith's (restart + database persistence). The unit's own reliability obligations are transactional integrity and honest error propagation — never a silent failure.

---

## Availability

Room availability follows the monolith's shared target: the room endpoints are part of the single `apps/api` deployable, so no unit-specific availability SLO exists beyond the system's own. Pilot success is measured per ASM5 (manual verification of the four success criteria), not by an automated availability percentage — consistent with the Q1 verification decision (performance-design.md).

## Fault tolerance

- **NFR3.3 — transactional writes**: each room write (create, update, deactivate) runs field validation, the BR2.3 active-name uniqueness check, and (for deactivation) the BR2.4 blocking-bookings read inside **one database transaction**. A failed check aborts the transaction; no partial row ever lands. Concurrent duplicate-name inserts are resolved by the partial unique index (loser → 409), so the transaction is the only concurrency control needed.
- **NFR3.3.1 — auth failure surfaces (per Q2 answer A)**: `AuthServiceV1.validateToken` is a plain synchronous in-process call; an auth failure throws and the room handler maps it to HTTP 401/403 (fail fast, no retry, no timeout wrapper). The requirement's intent — never a silent pass-through — is preserved; the "5s timeout" wording is HTTP-client language that does not apply in-process (see security-design.md). A thrown auth error is logged with context (observability-design.md, NFR-OBS-6).
- **NFR3.3.2 — honest reads**: `getRooms()` and `getBookings()` return an empty array **only** for "no rows" (unknown room, empty catalog, no matches). A database error during these reads propagates to the caller and is logged — it is never swallowed into an empty result. Empty means empty; error means error.

## Data durability / backup (NFR3.4, NFR3.4.1)

- Room rows persist in the shared database; a process restart loses no room data. Standard database backups apply to the room table (NFR3.4.1, Q5) — no unit-specific backup schedule.

## Graceful degradation (NFR3.5, NFR3.5.1)

- **Empty catalog is a normal state**: `GET /rooms` with no rooms returns HTTP 200 with an empty `rooms` array and `total: 0` (AC2.1.3); `getRooms()` returns `[]` (Contract 2). Consumers must not treat this as an error.
- **Fail closed on the safety check** (NFR3.5.1): the BR2.4 deactivation precondition reads the shared `bookings` table directly. If that read fails, deactivation fails with a server error (5xx) — the room is **not** deactivated on unverified bookings. A database outage must never silently open the deactivation gate.

## Recovery

Recovery is the shared monolith's: process restart plus database persistence. No unit-specific runbook, replication, or DR requirement applies at pilot scale.

## Data retention (NFR4.2)

Room rows — including soft-deactivated ones — are retained indefinitely (soft-delete model, WF2.5; no row is ever removed). No purge job exists for this unit in v1. NFR4.1 itself governs booking history and is owned by u4-booking; room rows follow the same "retain indefinitely" stance.
