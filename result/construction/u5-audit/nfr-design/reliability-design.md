# Reliability Design — u5-audit (AuditUnit)

> **Unit**: U5 AuditUnit (`service`)
> **Upstream**: reliability-requirements.md (NFR3.1–NFR3.5), performance-requirements.md, security-requirements.md, scalability-requirements.md, observability-requirements.md, tech-stack-decisions.md, functional-spec.md, contract-summary.md (Contracts 4/6/7)
> **Confirmed answers**: nfr-design-questions.md Q1 (A)

## Consistency & Durability Design (NFR3.1–NFR3.3)

The unit's reliability architecture is the same-transaction insert itself:

- **Strong consistency** (NFR3.1): `AuditServiceV1.logEvent` (Contract 4) executes its INSERT on
  the booking transaction's connection. The booking row and the audit row commit together or
  not at all — PostgreSQL's transaction boundary is the only mechanism involved, and no
  eventual path (queue, event, outbox-relay) exists anywhere in the module.
- **Zero data loss on restart** (NFR3.2): there is no in-memory buffer, queue, or write-behind
  cache at any layer of the module. What is committed is a PostgreSQL row, protected by the
  shared database's durability; what was not committed never existed.
- **Append-only durability** (NFR3.3): committed rows are terminal (functional-spec.md AuditLog
  lifecycle). Immutability is enforced at the privilege level — the application role holds
  INSERT/SELECT only (BR1.4) — so no application path can corrupt or lose history.

## Failure Behaviour Design (NFR3.4, NFR3.5, Q1=A)

**Fail fast, one attempt, no retry, no circuit breaker.** The call to `logEvent` is an
in-process call that shares the caller's transaction; there is no network boundary to make a
circuit breaker meaningful, and the transaction is already tainted by any statement failure —
a retry of the INSERT inside that transaction cannot succeed where the first failed for a
constraint or connection reason:

```typescript
// inside the booking transaction (BookingUnit's connection)
await auditServiceV1.logEvent(event); // one attempt; throws on any failure
// caller's transaction rolls back on the throw — no booking, no audit row
```

- Any insert error (constraint violation, connection loss, database unavailability) throws out
  of `logEvent`; BookingUnit's transaction rolls back and the booking operation fails to its
  caller as its own error (BR1.3, NFR3.4).
- **Fail-closed only** (NFR3.5): there is deliberately no degraded mode, no fallback, no
  buffered retry that commits a booking without its audit row. A missing audit entry is a
  correctness violation, not a degraded-but-acceptable state.
- Error details are surfaced to the caller's error handling; the module logs the failure to the
  structured log channel (observability-design.md) before the throw — the log line is the
  NFR4.1 write-failure signal.

## Health & Availability Design

- The unit has no separate SLO and no health endpoint of its own: it is a module, not a
  service. Its health signal is the write-failure rate (NFR4.1 of
  observability-requirements.md), which is by construction a booking-impact signal.
- Database unavailability → booking operations fail including their audit inserts; recovery is
  automatic when the database returns. No audit backlog exists to drain, because the write is
  transactional — the recovery scenario table of the requirements is design-true here.

## Recovery & Backup Design

| Scenario | Design behaviour |
|----------|------------------|
| Monolith crash before commit | PostgreSQL aborts the transaction; neither row exists; the client retries (idempotency key still applies, BR1.6) |
| Monolith crash after commit | Both rows persisted; nothing to recover |
| Database unavailability | Operations fail closed; no backlog; resume is normal operation |
| Rollback with partial insert attempt | Impossible — the INSERT is one statement in the transaction; rollback removes it atomically |

- **Backup**: audit rows are ordinary committed rows covered by the shared database's standard
  backup and point-in-time recovery. The unit defines no separate backup scheme; disaster
  recovery targets are the monolith's (Infrastructure Design owns them).

## Rejected Alternatives

- **One-shot in-transaction re-attempt on transient connection errors** (Q1=B): rejected — the
  failure classes that taint the transaction are exactly the ones a re-attempt cannot clear,
  and an in-transaction retry would only mask a problem that must surface to the caller.
- **Circuit breaker on the insert path**: no network hop; nothing to trip on.
- **Outbox / event-sourced audit**: breaks same-commit consistency (rejected in
  tech-stack-decisions.md).

## Traceability

- NFR3.1 → same-transaction insert (Contract 4 mechanism).
- NFR3.2 → no buffers/queues/caches at any layer.
- NFR3.3 → append-only, privilege-enforced terminal rows (BR1.4).
- NFR3.4 → one-attempt throw-out failure, rollback of the booking transaction.
- NFR3.5 → fail-closed by design, no degraded mode.