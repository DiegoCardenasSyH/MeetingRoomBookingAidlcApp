# Architecture Decision Records — Domain Design

> **Source**: Domain Design stage decisions
> **Scope**: Significant design choices with trade-offs and alternatives

---

## ADR-001: Component Decomposition — Four Core Components + SchedulingKernel + ConfigComponent

**Context**: The meeting room booking system has functional areas: authentication, room catalog, availability queries, booking lifecycle, audit logging, and configuration. The team must decompose these into logical components (code units) where each entity has exactly one owner.

**Decision**: Decompose into seven components:
1. **AuthComponent** — User, authentication, tokens, roles
2. **RoomComponent** — Room catalog CRUD and queries
3. **SchedulingKernel** — Pure scheduling logic (overlap detection, availability calculation, business hours enforcement)
4. **BookingComponent** — Booking lifecycle (create, view, cancel, list)
5. **AvailabilityComponent** — Read-optimized availability queries with room detail enrichment
6. **AuditComponent** — Immutable audit trail for booking events
7. **ConfigComponent** — Global configuration (business hours, rate limits)

**Consequences**:
- ✅ Clear separation of concerns: auth, catalog, scheduling logic, command (booking), query (availability), audit, config
- ✅ Each entity has exactly one owner (User→Auth, Room→Room, Booking→Booking, AuditLog→Audit, Config→Config)
- ✅ SchedulingKernel eliminates duplication between BookingComponent and AvailabilityComponent
- ✅ Components align with team boundaries (security, scheduling, booking, compliance)
- ✅ Testable in isolation (especially SchedulingKernel)
- ⚠️ More components than minimal (7 vs 1-2), but workshop scope benefits from clarity
- ⚠️ Synchronous calls between components add latency (mitigated: in-process calls, no network hop)

**Alternatives Rejected**:
- **Single "BookingDomain" component**: Mixes all concerns; violates SRP; hard to test; audit/auth/scheduling coupled.
- **Two components (Auth + Booking)**: Still couples scheduling, rooms, audit; ambiguous ownership of overlap logic.
- **Five components (separate AvailabilityComponent with own logic)**: AvailabilityComponent would duplicate scheduling logic or call BookingComponent (query→command anti-pattern). SchedulingKernel is the better abstraction.

---

## ADR-002: SchedulingKernel as a Separate Component (Not Embedded in BookingComponent)

**Context**: Overlap prevention (FR3.5, P1) and availability calculation (FR4) are needed by both BookingComponent (on create) and AvailabilityComponent (on query). Where does this logic live?

**Decision**: Extract pure scheduling logic into **SchedulingKernel** — a stateless component with no persistence. Both BookingComponent and AvailabilityComponent depend on it synchronously.

**Consequences**:
- ✅ Single source of truth for scheduling rules (overlap, business hours, adjacent booking semantics)
- ✅ Unit-testable in isolation with no database
- ✅ Enables CQRS-friendly separation: command (Booking) and query (Availability) share logic without coupling
- ✅ Reversible: can inline into BookingComponent later if component count becomes problematic
- ⚠️ Adds a component (7 total)
- ⚠️ Synchronous dependency: BookingComponent → SchedulingKernel → RoomComponent (for existing bookings)

**Alternatives Rejected**:
- **Embed in BookingComponent**: AvailabilityComponent would duplicate logic or call BookingComponent (wrong direction: query calling command).
- **Embed in AvailabilityComponent**: BookingComponent would call AvailabilityComponent (command calling query; violates CQRS).
- **Database-only (exclusion constraint only)**: No domain logic for business hours, availability calculation, or adjacent-booking semantics; pushes all logic to SQL, hard to test and evolve.

---

## ADR-003: Audit Logging via Synchronous Call to AuditComponent (Same Transaction)

**Context**: FR6 requires audit logging on every booking create/cancel. NFR2.4 requires audit on all booking actions. Options: sync call, async event, DB trigger, or distributed writes.

**Decision**: **BookingComponent calls AuditComponent.logEvent(...) synchronously within the same database transaction**.

**Consequences**:
- ✅ Strong consistency: audit record exists iff booking operation succeeds
- ✅ Explicit, testable: AuditComponent owns AuditLog entity; call is visible in code
- ✅ No infrastructure dependency (no message broker for workshop scope)
- ✅ Transactional rollback on audit failure (booking not created if audit fails)
- ⚠️ Synchronous call adds minimal latency (single INSERT in same transaction)
- ⚠️ Couples BookingComponent to AuditComponent (acceptable: audit is cross-cutting but booking is the primary producer)

**Alternatives Rejected**:
- **Async event (BookingCreated/BookingCancelled)**: Eventual consistency; audit log could lag; adds broker complexity for workshop scope.
- **DB trigger on Booking table**: Hidden logic; hard to test; couples audit schema to booking schema; no component owns AuditLog.
- **Distributed writes (each component writes AuditLog directly)**: No single owner of AuditLog entity; schema scattered; violates entity ownership rule.

---

## ADR-004: Overlap Prevention via Database Exclusion Constraint (with SchedulingKernel Check)

**Context**: FR3.5 requires rejecting overlapping bookings. P1 mandates DB-level unique constraint on (room_id, time_range). How to enforce in domain logic?

**Decision**: **Two-layer defense**:
1. **SchedulingKernel.checkOverlap(roomId, start, end)** — domain logic check before INSERT (returns conflict details for 409 response)
2. **PostgreSQL exclusion constraint** on `bookings` table: `EXCLUDE USING gist (room_id WITH =, tsrange(start_time, end_time) WITH &&)` — final guard at storage layer

**Consequences**:
- ✅ Domain logic provides rich error (conflicting booking details) for API response
- ✅ DB constraint is the ultimate guarantee (race-condition proof)
- ✅ SchedulingKernel encapsulates overlap logic for reuse by AvailabilityComponent
- ✅ Idempotency key also protected by DB unique constraint (FR3.8, P3)

**Alternatives Rejected**:
- **Application-level check only (SELECT FOR UPDATE)**: Race condition window between check and insert; complex locking.
- **DB constraint only**: No rich error details; API returns generic constraint violation.
- **Optimistic locking on booking**: Overkill for overlap; exclusion constraint is purpose-built.

---

## ADR-005: Idempotency via DB Unique Constraint on Idempotency Key

**Context**: FR3.8 requires idempotent booking creation via client-provided idempotency key. P3 references idempotency pattern.

**Decision**: **DB unique constraint on `idempotency_key` column** in `bookings` table. BookingComponent attempts INSERT; duplicate key → HTTP 200 with existing booking (idempotent retry).

**Consequences**:
- ✅ Simplest correct implementation — database handles race conditions
- ✅ No application-level locking or distributed coordination
- ✅ Works with SchedulingKernel check + booking insert in same transaction
- ⚠️ Idempotency key must be globally unique (not per-user); clients must generate UUIDs

**Alternatives Rejected**:
- **Application-level SELECT FOR UPDATE**: Race condition; more complex.
- **Separate idempotency table**: Extra component/table; no benefit over unique constraint on booking table.
- **Optimistic locking with version**: Overkill; unique constraint is atomic.

---

## ADR-006: Configuration via ConfigComponent (Cached Reads, Admin Writes)

**Context**: Business hours (US6.1, FR3.4, FR4.4) and rate limits (US6.2, NFR2.3) are cross-cutting configuration needed by SchedulingKernel, BookingComponent, AvailabilityComponent.

**Decision**: **ConfigComponent** owns configuration entities (BusinessHoursConfig, RateLimitConfig). Domain components read via synchronous call with in-memory cache (TTL). Admin writes via ConfigComponent endpoints.

**Consequences**:
- ✅ Single source of truth for config; schema changes isolated to ConfigComponent
- ✅ Cached reads avoid DB hit on every request (TTL ~60s)
- ✅ Admin CRUD isolated; domain components read-only
- ✅ Reversible: can move to direct DB reads or external config service later
- ⚠️ Synchronous call on cache miss (rare)
- ⚠️ Cache staleness window (TTL); acceptable for business hours (rarely change)

**Alternatives Rejected**:
- **Direct DB reads by each component**: Couples components to config schema; duplicate cache logic; schema changes ripple.
- **Environment variables only**: No admin UI; no runtime updates; can't store complex structures (timezone, days).
- **External config service (Consul, etcd)**: Overkill for workshop scope; adds infrastructure.

---

## ADR-007: Authentication via AuthComponent (Sync Token Validation)

**Context**: NFR2.1 requires all endpoints authenticated. JWT validation and role extraction needed by all components.

**Decision**: **AuthComponent validates tokens synchronously**. Each component calls `AuthComponent.validateToken(token)` on inbound requests. AuthComponent extracts `user_id` and `role`, returns to caller.

**Consequences**:
- ✅ Centralized auth logic (JWT parsing, expiry, signature, role extraction)
- ✅ Components don't share secrets/keys; only AuthComponent holds signing key
- ✅ Token format changes isolated to AuthComponent
- ✅ Testable: components can mock AuthComponent
- ⚠️ Synchronous call on every request (in-process, fast)
- ⚠️ AuthComponent becomes a central dependency (but stateless, scalable)

**Alternatives Rejected**:
- **API Gateway / Middleware validates JWT**: Gateway would need to pass user_id/role as headers; components still need to trust gateway; harder to test in isolation; couples to gateway tech.
- **Each component validates JWT locally**: Duplicates validation logic; all components need signing key (security risk); token format changes ripple.

---

## ADR-008: Rate Limiting at API Gateway (Not Domain Component)

**Context**: NFR2.3 requires 10 req/min/user on booking endpoints. US6.2 specifies rate limiting enforcement.

**Decision**: **Rate limiting enforced at API Gateway / Middleware layer** (infrastructure), not in domain components. ConfigComponent stores rate limit config; gateway reads it.

**Consequences**:
- ✅ Protects all endpoints uniformly (including auth, rooms, availability)
- ✅ Domain components stay focused on business logic
- ✅ Gateway can enforce before request reaches application (DoS protection)
- ✅ ConfigComponent provides config; gateway implementation is infra concern
- ⚠️ Requires gateway support (standard in Kong, AWS API Gateway, nginx, etc.)

**Alternatives Rejected**:
- **AuthComponent enforces rate limit**: Couples auth to rate limiting; AuthComponent called on every request anyway but adds state (counters).
- **BookingComponent enforces**: Only protects booking endpoints; misses auth, rooms, availability.
- **Dedicated RateLimitComponent**: Extra component; all components must call it; gateway is the natural place.

---

## ADR-009: Single Shared Database (Component-Owned Tables, FKs Across Components)

**Context**: CON8 defers tech stack. Question A in Domain Design asked: shared DB or separate DBs per component?

**Decision**: **Single shared PostgreSQL database**. Each component owns its tables; foreign keys across component tables are allowed (e.g., `bookings.room_id → rooms.room_id`, `bookings.user_id → users.employee_id`).

**Consequences**:
- ✅ Simpler for workshop scope: one DB, one connection pool, transactions across components work naturally
- ✅ Referential integrity enforced by DB (FKs)
- ✅ SchedulingKernel exclusion constraint and idempotency unique constraint work natively
- ✅ AuditComponent INSERT in same transaction as BookingComponent INSERT
- ⚠️ Components couple to shared schema (mitigated: each component owns its tables; schema changes coordinated)
- ⚠️ Not "true" microservice isolation (acceptable for workshop; migration path documented)

**Alternatives Rejected**:
- **Separate databases per component**: True loose coupling, but complex for workshop: distributed transactions for booking+audit, no FKs, SchedulingKernel exclusion constraint can't span DBs, extra infra.
- **Shared DB but no cross-component FKs**: Loses referential integrity; application must enforce (error-prone).

---

## ADR-010: AvailabilityComponent as Separate Query Component (CQRS-Lite)

**Context**: Availability queries (FR4, Epic 3) are read-heavy, need room details, and differ from booking commands.

**Decision**: **Separate AvailabilityComponent** for read-optimized queries. It calls SchedulingKernel (shared logic) and RoomComponent (room details). No writes.

**Consequences**:
- ✅ Separates query model from command model (CQRS-lite)
- ✅ AvailabilityComponent can be scaled independently (read replicas, caching)
- ✅ BookingComponent stays focused on command logic (create, cancel)
- ✅ SchedulingKernel reused — no duplication
- ⚠️ Extra component (but minimal logic — mostly orchestration)

**Alternatives Rejected**:
- **BookingComponent handles availability queries**: Mixes read/write; booking component becomes bloated; harder to optimize reads.
- **RoomComponent handles availability**: RoomComponent owns Room entity but not booking data; would need to call BookingComponent (cycle).
- **Merge AvailabilityComponent into SchedulingKernel**: SchedulingKernel is pure logic; AvailabilityComponent adds auth, room enrichment, HTTP concerns.

---

## Summary of Component-Boundary Trade-offs

| Decision | Chosen | Key Trade-off | Reversibility |
|----------|--------|---------------|---------------|
| Component count | 7 components | More components vs. clarity/SRP | High (can merge) |
| Scheduling logic | Separate SchedulingKernel | Extra component vs. single source of truth | High (inline) |
| Audit logging | Sync call, same transaction | Latency vs. strong consistency | Medium |
| Overlap prevention | Domain check + DB constraint | Two-layer vs. simplicity | Low (constraint stays) |
| Idempotency | DB unique constraint | Simplicity vs. global key scope | Low |
| Configuration | ConfigComponent + cache | Extra component vs. schema isolation | High |
| Authentication | AuthComponent sync validate | Central dep vs. duplicated logic | Medium |
| Rate limiting | API Gateway | Infra vs. domain concern | High |
| Database | Single shared DB | Simplicity vs. isolation | Medium (migrate later) |
| Availability | Separate component | CQRS-lite vs. component count | High |