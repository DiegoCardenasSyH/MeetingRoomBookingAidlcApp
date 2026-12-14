# Code Generation Plan — u5-audit (AuditUnit)

> **Unit**: U5 AuditUnit (`service`) — immutable audit trail, admin-only query
> **Repo**: meeting-room-booking-app (Teams Across Repos — all application code lives in that repo's folder; source-manifest paths are repo-relative)
> **Conversation language**: English

## Summary

- Builds: the AuditUnit module of the monolith — `AuditServiceV1.logEvent` (same-transaction audit insert), the admin-only `GET /audit` endpoint with filters and pagination, the `audit_log` schema with its privilege model, and structured log-line instrumentation
- Touches: `src/audit/` (service, repository, route, mapper), `src/db/migrations/005_audit_log.sql`, `src/db/roles/`, `test/audit/`, `src/app.ts` (route registration only), `src/logging/` (log-line helper)
- Tests: 8 unit tests (Minimal strategy — one per requirement, happy-path floor per component), written after each layer's implementation (test-after)

## Testing Contract

```json
{
  "version": 1,
  "methodology": "test-after",
  "source": "team",
  "ordering": "implement → test",
  "scope": "workshop",
  "test_strategy": "minimal",
  "project_type": "greenfield",
  "applicable_notes": [
    {
      "layer": "org",
      "text": "We treat tests as a first-class deliverable in every Bolt. The specific\nmethodology (TDD, BDD, ATDD, or classic test-after) is affirmed at\npractices-discovery and recorded in `team.md` under this heading with explicit\n`Methodology` and `Ordering` fields; Code Generation resolves those fields\nindependently from coverage, tooling, and scope notes.\n\nWhen no posture has been affirmed, our default per scope is:\n- **Methodology**: test-after\n- **Ordering**: implement each applicable testable layer, then write and run\n  that layer's tests.\n- `mvp`, `enterprise`, `feature`, `infra` add an 80% line-coverage\n  floor and CI execution before merge.\n- `bugfix`, `security-patch` add a targeted regression for the specific\n  bug/vulnerability and require the existing suite to remain green.\n- `express` uses the Minimal strategy: requirement-driven unit tests (one per\n  requirement, with a happy-path floor per component); existing tests remain\n  green.\n- `poc`, `refactor`, `workshop`, `classic` add no extra new-test floor and require the\n  existing suite to remain green.\n\nThe active `Test Strategy` still applies in every scope and determines test\nvolume/types. Scope floors are additive; they never reduce or replace the\nselected strategy.\n\nBuild and Test verifies defined coverage floors and affirmed quality targets;\nthey may not be weakened to make a step pass.\n\nAffirm a stricter posture in `team.md` if the team commits to one."
    },
    {
      "layer": "team",
      "text": "**Org default for `workshop` scope**:\n- **Methodology**: test-after\n- **Methodology evidence**: implement each applicable testable layer, then write and run that layer's tests\n- **Ordering**: implement → test\n- **Scope floors**: `poc`, `refactor`, `workshop`, `classic` add no extra new-test floor; existing suite must remain green\n\n**Team's previously affirmed practice** (team.md):\n- **Methodology**: TDD for domain layer, test-after for adapters/infrastructure\n- **Coverage**: 80% line coverage floor project-wide (additive to selected Test Strategy)\n- **Mutation testing**: Not required for workshop scope\n\n**Affirmed for this project** — **TDD for domain layer, test-after for adapters; 80% line coverage project-wide**:\n\n- **Methodology**: TDD (test-first) for domain layer (booking logic, overlap prevention, cancellation rules); test-after for adapters (database, HTTP, external services)\n- **Methodology evidence**: Write failing test for domain rule → implement minimal code to pass → refactor; for adapters, implement integration then write contract/integration tests\n- **Ordering**: For domain layer: test → implement → refactor. For adapters: implement → test.\n- **Coverage**: 80% line coverage minimum project-wide (additive to selected Test Strategy). Existing test suite must remain green on every merge.\n- **Mutation testing**: Not required for workshop scope.\n\n**Rationale**: The team affirmed this hybrid posture. The domain layer (overlap prevention, cancellation rules) benefits from TDD for correctness; adapters are integration-heavy and suit test-after. 80% coverage floor ensures quality even for workshop scope.\n\n---"
    }
  ],
  "obligations": {
    "strategy": "minimal",
    "strategy_volume": [
      "One verifiable test per requirement at the narrowest effective level.",
      "At least one happy-path unit test per component.",
      "Unit tests are the default; a bugfix/security scope floor may require an integration or E2E regression when that is the narrowest level that reproduces the defect."
    ],
    "scope_floor": [
      "Keep the existing test suite green.",
      "This scope adds no extra new-test floor beyond the selected test strategy."
    ],
    "combination_rule": "Apply every selected-strategy obligation and every scope-floor obligation; neither replaces the other, and a targeted scope regression may add the narrowest necessary test type beyond the strategy default."
  },
  "plan_profile": {
    "methodology": "test-after",
    "runner_step": "Bootstrap the minimal test runner/configuration and record the exact unit-scoped command.",
    "runner_ready_before_first_test": true,
    "testable_layers": [
      "Data model / database behavior",
      "Repository / data access",
      "Business logic",
      "API / endpoint",
      "Frontend behavior"
    ],
    "steps": [
      "Project structure and production configuration skeleton.",
      "Bootstrap the minimal test runner/configuration and record the exact unit-scoped command.",
      "Data model / database behavior - implement.",
      "Data model / database behavior - write and run its tests after implementation.",
      "Repository / data access - implement.",
      "Repository / data access - write and run its tests after implementation.",
      "Business logic - implement.",
      "Business logic - write and run its tests after implementation.",
      "API / endpoint - implement.",
      "API / endpoint - write and run its tests after implementation.",
      "Frontend behavior - implement.",
      "Frontend behavior - write and run its tests after implementation.",
      "Environment/build configuration.",
      "Documentation and traceability."
    ]
  },
  "input_sha256": "sha256:62e7791f2e208d9595e244440f217fdef2a0bcd128d1989a6d9addbd584483ca",
  "contract_sha256": "sha256:2cd995aeabea929348d338bf0b7fe176d2dbf80e87ae969cb2574889b3117945"
}
```

## Implementation Steps

### Step 1 — Project structure and production configuration skeleton
- [x] Create `src/audit/` module skeleton (`audit.service.ts`, `audit.repository.ts`, `audit.routes.ts`, `audit.mapper.ts`) — implementation envelope for U5 (unit-of-work.md U5 step order: entity+repo, logEvent, admin endpoint)
- [x] Add `AUDIT_LOG_TABLE=audit_log` module configuration to the monolith's config module; no audit-specific secret (Q5 infrastructure answers: env files only)
- Traces: US5.3 / U5 definition; FR6.1
- Stories: US5.3 (Cancellation Audit Logging), AC5.3.1–AC5.3.4

### Step 2 — Bootstrap the test runner and record the exact unit-scoped command
- [x] Verify the monolith's test runner configuration (Vitest) resolves `test/audit/**`; the exact command is recorded in `unit-test-instructions.md` and must run before the first test step
- Traces: test framework readiness for every later step
- Stories: (testing infrastructure — serves all US5.3 criteria)

### Step 3 — Database schema: `audit_log` table, constraints, index, and role grants
- [x] Migration `src/db/migrations/005_audit_log.sql`: create `audit_log` with columns `audit_id` (UUID, PK, generated — entities.md `AuditLog.audit_id`), `user_id` (UUID, NOT NULL — AuditLog.user_id), `action` (enum BookingCreated|BookingCancelled — AuditLog.action), `room_id` (UUID, NOT NULL — AuditLog.room_id), `start_time`/`end_time` (UTC timestamps, NOT NULL — AuditLog.start_time/end_time), `idempotency_key` (UUID, nullable, UNIQUE — AuditLog.idempotency_key, BR1.1 correlation), `cancelled_by` (UUID, nullable — AuditLog.cancelled_by, BR1.7), `reason` (text, nullable — AuditLog.reason, FR5.4/AC5.2.3), `timestamp` (UTC, generated — AuditLog.timestamp, BR2.1 ordering)
- [x] Table constraints encoding entities.md `entity_constraints`: a CHECK enforcing "BookingCreated requires idempotency_key, forbids cancelled_by/reason; BookingCancelled forbids idempotency_key, requires cancelled_by" (BR1.7, FR6.1), and `start_time < end_time` (FR3.6 semantics on copied window)
- [x] Index: single-column index on `timestamp DESC` — `(timestamp DESC)` ordering for BR2.1 newest-first pagination (Q2=A of nfr-design)
- [x] Role grants: DB init script `src/db/roles/005-audit-role.sql` — create the audit-scoped role owning the table (indexes, constraints), grant the application role INSERT + SELECT on `audit_log` only; no UPDATE, no DELETE (BR1.4)
- Traces: FR6.1, FR6.2, BR1.4, BR1.7, BR2.1; NFR2.4 (security-design), NFR3.3 (reliability-design); NFR2.6-inception (parameterized)
- Stories: AC5.3.1, AC5.3.2, AC5.3.4, AC5.2.3

### Step 4 — Write and run the schema/repo-layer tests
- [x] `test/audit/audit.repository.test.ts`: run the unit-scoped command — covers INSERT of a valid BookingCreated row (BR1.1 shape), INSERT of a valid BookingCancelled row with cancelled_by and optional reason (BR1.2/BR1.7), CHECK-constraint rejection of an invalid shape (BookingCreated with reason; BookingCancelled without cancelled_by), and SELECT with filters + pagination (BR2.1/BR2.2). Test-after: Step 3 is complete first
- Traces: FR6.1, FR6.2, BR1.1, BR1.2, BR1.4, BR1.7, BR2.1, BR2.2
- Stories: AC5.3.1, AC5.3.2, AC5.3.4

### Step 5 — Repository layer: parameterized INSERT and SELECT
- [x] `src/audit/audit.repository.ts`: `insertAuditRow(conn, row)` — single parameterized INSERT executed on the caller's transaction connection (Contract 4 same-transaction; NFR3.1); no UPDATE/DELETE code path exists anywhere in the module (BR1.4)
- [x] `selectAuditRows(conn, filters, page)` — parameterized SELECT with AND-combined optional filters (action, userId, roomId, startDate, endDate — BR2.2), ORDER BY `timestamp DESC`, OFFSET/LIMIT per pagination (BR2.1), plus a parameterized COUNT for `total`
- Traces: FR6.2, FR6.3, BR1.4, BR2.1, BR2.2; NFR2.7 (security-design parameterized-only)
- Stories: AC5.3.4, FR6.2

### Step 6 — Write and run the repository-layer tests
- [x] Extend `test/audit/audit.repository.test.ts`: filter combinations (action+room, date range bounds inclusive per BR2.2 "AND-combined"), empty result set returns empty array (WF3 step 7), newest-first ordering (BR2.1), pagination slicing with default pageSize 50 (BR2.1). Test-after: Step 5 complete first
- Traces: FR6.2, BR2.1, BR2.2
- Stories: AC5.3.4

### Step 7 — Business logic: `AuditServiceV1.logEvent` and the write-outcome log line
- [x] `src/audit/audit.service.ts`: implement `AuditServiceV1` interface from Contract 4 — maps each `AuditEvent` variant to the AuditLog row shape (BookingCreated: idempotency_key set, cancelled_by/reason null; BookingCancelled: cancelled_by required, reason optional — BR1.7), executes one INSERT via the repository on the caller's connection, one attempt, throws on any failure (Q1=A fail-fast; BR1.3)
- [x] Emit the `audit_write` structured JSON log line per observability-design.md (`signal`, `event_type`, `booking_id`, `outcome: inserted|insert_failed`, `error_code`, `duration_ms`, `request_id`) via the monolith's log helper; reason text is never echoed (BR1.7 discipline)
- Traces: FR6.1, FR6.2, BR1.1, BR1.2, BR1.3, BR1.7; NFR2.1 (performance-design single-statement insert), NFR3.4/3.5, NFR4.1 (observability-design write line)
- Stories: AC5.3.1, AC5.3.2, AC5.2.3

### Step 8 — Write and run the service-layer tests
- [x] `test/audit/audit.service.test.ts`: happy-path BookingCreated event → correct row + `inserted` log outcome (AC5.3.1); BookingCancelled with admin reason → cancelled_by admin id, reason stored, log line without reason text (AC5.2.3, BR1.7); insert failure → throws, `insert_failed` line emitted, exactly one attempt (no retry — Q1=A, BR1.3). Test-after: Step 7 complete first
- Traces: FR6.1, BR1.2, BR1.3, BR1.7; NFR3.4, NFR4.1
- Stories: AC5.3.1, AC5.3.2, AC5.2.3

### Step 9 — API/endpoint layer: `GET /audit`
- [x] `src/audit/audit.routes.ts`: register the admin-only route on the monolith — `AuthServiceV1.validateToken` (Contract 6) → role check: employee → 403 problem detail (BR1.5, NFR2.2), invalid token → 401 (NFR2.1); parameter validation: `action` enum check, numeric positive `page`/`pageSize` (default 1/50), ISO date bounds → else 400 (BR2.1, NFR2.7); map repository rows to `AuditLogEntry` per Contract 7 (auditId, userId, action, roomId, startTime, endTime, timestamp, cancelledBy/reason when present, idempotencyKey on creations) with `Pagination` object; empty result = 200 with empty array (WF3 step 7); RFC 7807 errors with generic detail (NFR2.8)
- [x] Register the route in `src/app.ts` (route registration only — the only shared file this plan touches)
- Traces: FR6.3, BR1.5, BR2.1, BR2.2; NFR2.1, NFR2.2, NFR2.7, NFR2.8 (security-design)
- Stories: AC5.3.3 (admin-only), AC5.3.4

### Step 10 — Write and run the endpoint-layer tests
- [x] `test/audit/audit.routes.test.ts`: admin query returns newest-first paginated entries (AC5.3.4); employee token → 403 (AC5.3.3); invalid action value → 400 (BR2.2); invalid paging → 400 (BR2.1); empty result → 200 empty array (WF3 step 7). Auth dependency mocked per unit-test-instructions.md. Test-after: Step 9 complete first
- Traces: FR6.3, BR1.5, BR2.1, BR2.2
- Stories: AC5.3.3, AC5.3.4

### Step 11 — Environment/build configuration
- [x] No new build configuration: the audit module is a path of the monolith already covered by tsconfig/ESLint; add `test/audit/` to the Vitest include patterns if the monolith's config scopes includes explicitly
- Traces: infrastructure-specification.md (IaC approach — compose/deploy files are monolith-level, already built; this unit adds no deployment artifact)

### Step 12 — Documentation and traceability
- [x] Inline JSDoc on `AuditServiceV1` implementation documenting the same-transaction contract (Contract 4), the fail-fast one-attempt behaviour (BR1.3), and the immutability guarantee (BR1.4)
- [x] `code-summary.md` and traceability coverage rows recorded from the finished files

## Assumptions

- `timestamp` column name for the AuditLog commit time (entities.md `AuditLog.timestamp`) — Step 3; the column ordering and the entity name it carries are from entities.md, but the column itself is the persistence layer's choice per entities.md "assigned by the persistence layer".
- Count query for `total` (BR2.1 pagination object) — Step 5; the contract's `Pagination.total` requires a total, and neither the entity nor the NFR designs names the count mechanism.

## Not built here

- BookingUnit's call sites (U4 calls `logEvent` inside its transactions — owned by u4-booking; the unit-test instructions stub it)
- `AuthServiceV1` implementation (owned by u1-auth; mocked per contract)

## Story Traceability

| Plan step | Story / criterion |
|-----------|-------------------|
| Steps 1, 3–8 | US5.3 (AC5.3.1, AC5.3.2, AC5.3.4), AC5.2.3 data delivered (cancelled_by, reason) |
| Steps 5, 9–10 | AC5.3.3 (admin-only read) |
