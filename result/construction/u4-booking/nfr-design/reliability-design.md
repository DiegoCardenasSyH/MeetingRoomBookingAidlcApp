# Reliability Design — u4-booking (BookingUnit)

> **Unit**: u4-booking (U4 BookingUnit, `service`)
> **Upstream**: reliability-requirements.md, performance-requirements.md, security-requirements.md, scalability-requirements.md, observability-requirements.md, tech-stack-decisions.md, functional-spec.md, contract-summary.md
> **Answers**: nfr-design-questions.md (Q1 delegate validation, Q3 fan-out budget, Q5 pool sizing)

## Availability Stance (REL-u4.1, REL-u4.2)

- **Best-effort for the workshop pilot**: no formal SLO is committed (the requirements stage recorded this choice). Uptime is measured and charted, so an SLO can be adopted later with no new plumbing; if one is adopted, the org operation guardrails apply (specific percentage over a stated window, alert thresholds below breach).
- **`/health` ships from day one**: process liveness plus one deep check (DB connectivity). It serves future SLO work and the staging environment's restart automation.

## Failure Model: Fail Closed

There is deliberately **no degraded mode for booking writes**: a booking without its audit entry must never persist (BR4.1). Every downstream failure surfaces to the caller; nothing is swallowed or guessed.

| Failure | Design response | Requirement |
|---|---|---|
| `AuthServiceV1` timeout / error | Fail closed: 401/503-class RFC 7807; never an unauthenticated fallback | REL-u4.5, NFR2.1 |
| `RoomServiceV1.getBookings` timeout (2 s) | Booking fails 503-class; transaction rolls back — no booking row, no audit row, no partial state; availability fan-out fails whole-query (Q3: no partial answers) | REL-u4.3 |
| Audit write failure | Rolls back the booking operation — all-or-nothing in one transaction | REL-u4.4, Contract 4 |
| DB connection not acquired in 5 s | 503-class surfaced to the caller (pool pressure valve, Q5) | Construction guardrails |
| Invalid business-hours config state | Fatal at startup, not per-request | reliability-requirements.md error semantics |
| Lost double-booking race | Exclusion constraint violation mapped to 409 + suggestions — deterministic, not a failure | NFR3.2, BR1.3 |

## Resilience Pattern Choices

- **No retries inside the booking transaction** (recorded in the requirements stage): a retried in-transaction operation risks duplicate side effects; the client decides whether to retry. The idempotency key (BR1.5) makes a client retry of `POST /bookings` safe by design.
- **Timeouts, not circuit breakers**: all collaborators are in-process (Contracts 1–4), so there is no network failure domain for a circuit breaker to isolate. Each logical call budget (auth 5 s, RoomUnit 2 s) is enforced as a race against the call's promise; a slow downstream DB operation inside a collaborator is the failure these budgets catch.
- **Parallel fan-out with a hard aggregate deadline** (Q3): the availability query's per-room calls run under one 2 s deadline; exceeding it fails the whole query rather than returning a partial availability answer.
- **Fail-fast startup**: config validation and pool creation fail at startup. A misconfigured unit refuses to serve rather than serving on a broken basis.

## Health Checks

- `GET /health` (OBS-u4.2, REL-u4.2): shallow process liveness always; DB connectivity as the one deep check (a `SELECT 1` on the pool). No auth required for the probe; it exposes no data.
- Load-balancer-style shallow checks can use the same endpoint; the deep DB check makes it useful for restart automation too.

## Data Durability and Recovery

- **Zero data loss on restart** (NFR3.1): booking, config, and (via AuditUnit) audit state persist in PostgreSQL; nothing durable lives only in process memory. The TTL cache (Q4) is repopulated from the DB after a restart — losing it costs one config read, not data.
- **Backup/restore** of PostgreSQL is an infrastructure/operations concern for the shared instance; this unit's obligation is to hold no durable state outside the DB (REL-u4.6).

## Graceful Degradation

- **Writes**: none — fail closed (above).
- **Reads**: may surface 503-class when RoomUnit is unreachable; availability answers are **never fabricated from stale data** (a stale availability answer could cause a booking attempt that then conflicts — the requirement is to fail the query, not guess).
- **Cancelled slots** recover for free: cancellation is a status update (BR2.3), so a cancelled booking's slot is immediately bookable again with no rebuild step.

## Error Semantics

Every failure maps to the RFC 7807 table in functional-spec.md (401/403/400/409/404; 503-class for downstream timeouts). Recoverable vs fatal: a downstream timeout or transient DB error is surfaced to the caller (retry is the client's decision); a misconfiguration is fatal at startup. Errors are counted per class (observability) and logged with the request outcome.
