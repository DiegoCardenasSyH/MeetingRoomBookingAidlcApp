# Reliability Requirements — u2-room (RoomUnit)

> **Unit**: u2-room (RoomUnit, `service`) — Room catalog management
> **Sources**: `requirements.md` (NFR3, NFR4), `functional-spec.md` (WF2.3–WF2.6), `rules.md` (BR2.3–BR2.6, BR2.9), `contract-summary.md` (Contracts 2, 5), `nfr-requirements-questions.md` (Q5)

---

## Availability

- Room availability follows the monolith's shared target: the room endpoints are part of the single `apps/api` deployable, so no unit-specific availability SLO is defined beyond the system's own; pilot success is measured per ASM5 (manual verification of the four success criteria), not by an automated availability percentage.

## Fault tolerance

- **NFR3.3** (derived from NFR3.1): Room writes are transactional: the BR2.3 name check, field validation, and the insert/update commit in one database transaction — a failed check leaves no partial row.
- **NFR3.3.1**: Token validation failure (Contract 5: 5s timeout, no retries) is a fail-fast error surfaced as HTTP 401/403 — never a silent pass-through (Construction guardrail: errors surfaced, silent failures not acceptable).
- **NFR3.3.2**: `getRooms()` and `getBookings()` (WF2.6, Contract 2) return an empty array for an unknown room or no matches — a database error during these reads propagates to the caller and is logged; it is never swallowed into an empty result (an empty array means "no rows", not "error").

## Data durability / backup

- **NFR3.4** (derived from NFR3.1): Room rows persist in the shared database; a restart loses no room data (NFR3.1 applies to the room table as it does to bookings).
- **NFR3.4.1** (Q5): Standard database backups apply to the room table; no special backup schedule beyond the database's own is required for room data.

## Graceful degradation

- **NFR3.5**: Empty catalog is a normal state, not a fault: `GET /rooms` with no rooms configured returns HTTP 200 with an empty `rooms` array and `total: 0` (AC2.1.3); `getRooms()` returns `[]` (Contract 2) — consumers must not treat this as an error.
- **NFR3.5.1**: The deactivation precondition check (BR2.4) reads the shared `bookings` table directly; if that read fails, deactivation fails with a server error (5xx) rather than deactivating a room with unverified bookings — fail closed on the safety check.

## Recovery

- Recovery is the shared monolith's: process restart plus database persistence. No unit-specific runbook, replication, or DR requirement applies at pilot scale.

## Data retention

- **NFR4.2** (derived from NFR4.1, Q5): Room rows — including soft-deactivated ones — are retained indefinitely, consistent with the soft-delete model (no row is ever removed, WF2.5); no purge job exists for this unit in v1. (NFR4.1 itself governs booking history and is owned by u4-booking; room rows follow the same "retain indefinitely" stance.)
