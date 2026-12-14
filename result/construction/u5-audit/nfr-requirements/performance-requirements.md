# Performance Requirements — u5-audit (AuditUnit)

> **Unit**: U5 AuditUnit (`service`)
> **Upstream**: requirements.md (NFR1), contract-summary.md (Contracts 4/6/7), functional-spec.md, rules.md
> **Confirmed answers**: nfr-requirements-questions.md Q1 (A)

Conversation language: English

## Targets

| ID | Requirement | Target | Rationale |
|----|-------------|--------|-----------|
| NFR1.1 | Audit insert latency | p95 < 50ms, measured inside the booking transaction | The insert runs inside the booking create/cancel transaction (BR1.1–BR1.3, Contract 4), so its cost lands directly on the booking budget (NFR1.2-inception: booking create p95 < 500ms). A 50ms p95 leaves ample headroom. |
| NFR1.2 | Admin audit query latency | GET /audit p95 < 300ms at pilot scale (50 concurrent users, 5–10 rooms) | No inception target existed for the query; pilot-scale budget confirmed in Q1=A. Supportable by the `timestamp DESC` index and pagination (BR2.1). |
| NFR1.3 | Resource budget | The audit module consumes no dedicated resources: it shares the monolith's connection pool and process budget, and must stay well inside the monolith's 50-concurrent-user envelope (NFR1.3-inception) | Monolith-shared decision (Q4=A). |

## Budget Allocation

- Booking create (p95 < 500ms, inception NFR1.2) → audit insert contributes at most 50ms p95 of it.
- Booking cancel — no separate inception budget; the same audit insert budget applies.
- GET /audit — dedicated 300ms p95 budget (NFR1.2 above); the admin query is not on any user-facing hot path.

## Measurement

- **Audit insert p95**: instrumented around the `AuditServiceV1.logEvent` call in integration tests and staging (WF4 scenario of functional-spec.md as the harness).
- **GET /audit p95**: measured at the HTTP boundary during staging load at pilot scale, on the paginated default page size (50, BR2.1).

## Growth Assumptions

- The audit table grows by roughly 2 rows per booking operation (one create, one cancel). At pilot volume this is negligible for the insert; the query budget protects the read path as the table grows.

## Benchmarks

- Happy path: WF4 steps 1–4 (create → cancel → admin cancel → paginated query) complete within the targets above.
- Edge cases: query under filters (BR2.2) and deep pages (highest page number available) stay inside the GET /audit budget.

## Traceability

- NFR1.1, NFR1.2, NFR1.3 cover inception NFR1 for this Unit; booking-flow latency requirements themselves (NFR1.1/NFR1.2-inception) are owned by U4 and only budget for the audit insert here.
