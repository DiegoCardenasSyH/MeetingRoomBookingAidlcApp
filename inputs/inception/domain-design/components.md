# Domain Design — Component Catalogue

> **Source**: Domain Design questions (answered) + Requirements + User Stories
> **Scope**: Logical building blocks — code you write, not infrastructure

---

## Part A — Machine-Readable Catalogue

```yaml
components:
  - name: AuthComponent
    summary: Authentication, identity, and authorization — issues tokens, validates credentials, extracts roles
    behaviour: >
      Issues JWT access tokens on valid login (employee ID/email + password).
      Validates JWT on each request, extracts user_id and role (employee/admin).
      Enforces role-based access: admin endpoints return 403 for employee tokens.
      Token refresh via refresh token rotation.
    responsibilities:
      - User authentication (login, token issuance)
      - Token validation and role extraction
      - User identity management (employee ID, display name, role)
      - Token refresh
    depends_on: []
    dependents:
      - component: RoomComponent
        interaction: Validates admin token for room CRUD
        style: sync
      - component: BookingComponent
        interaction: Validates token on every booking request
        style: sync
      - component: AvailabilityComponent
        interaction: Validates token on availability queries
        style: sync
      - component: AuditComponent
        interaction: Validates admin token for audit log access
        style: sync
    external_dependencies: []
    entities:
      - name: User
        identifier: employee_id
        attributes: [employee_id, email, display_name, role, password_hash, refresh_token_hash]
        references: []

  - name: RoomComponent
    summary: Room catalog management — CRUD for rooms, provides room details to other components
    behaviour: >
      Manages room entities (ID, name, capacity, location, status).
      Admin-only create/update/deactivate; employees read-only list/detail.
      Soft-delete (deactivate) prevents removal when active/future bookings exist.
      Provides room details to AvailabilityComponent for availability responses.
    responsibilities:
      - Room catalog CRUD (admin)
      - Room listing and detail queries (employee)
      - Room status management (active/deactivated)
    depends_on:
      - component: AuthComponent
        interaction: Validates admin token for write operations
        style: sync
    dependents:
      - component: AvailabilityComponent
        interaction: Fetches room details for availability responses
        style: sync
      - component: BookingComponent
        interaction: Fetches room details and existing bookings for overlap check
        style: sync
    external_dependencies:
      - name: PostgreSQL
        kind: database
        purpose: Persists Room entities
    entities:
      - name: Room
        identifier: room_id
        attributes: [room_id, name, capacity, location, status]
        references: []

  - name: SchedulingKernel
    summary: Core scheduling logic — overlap prevention, availability calculation, business hours enforcement
    behaviour: >
      Pure domain logic for scheduling: checks time-range overlaps using DB exclusion constraint,
      calculates availability for a time range, enforces business hours (Mon-Fri 08:00-18:00 default).
      No persistence — receives data from callers, returns computed results.
      Used by both BookingComponent (on create) and AvailabilityComponent (on query).
    responsibilities:
      - Overlap detection (time-range intersection)
      - Availability computation (free/busy for time range)
      - Business hours validation (configurable, timezone-aware)
      - Adjacent booking allowance (end-exclusive semantics)
    depends_on:
      - component: RoomComponent
        interaction: Fetches existing bookings for a room in a time range
        style: sync
      - component: ConfigComponent
        interaction: Reads business hours configuration
        style: sync
    dependents:
      - component: BookingComponent
        interaction: Calls checkOverlap before creating booking
        style: sync
      - component: AvailabilityComponent
        interaction: Calls computeAvailability for query responses
        style: sync
    external_dependencies:
      - name: PostgreSQL
        kind: database
        purpose: Executes exclusion constraint check via raw query
    entities: []

  - name: BookingComponent
    summary: Booking lifecycle — create, view, cancel, list; enforces idempotency and ownership
    behaviour: >
      Creates bookings with room_id, user_id, start, end, idempotency_key.
      Calls SchedulingKernel to check overlap before insert.
      Uses DB unique constraint on idempotency_key for idempotent creation.
      Only booking owner (or admin) can view/cancel; cancels immediately free the slot.
      Audit log written in same transaction as booking insert.
    responsibilities:
      - Booking creation (with overlap check + idempotency)
      - Booking retrieval (owner or admin)
      - Booking listing (paginated, owner-scoped or admin-all)
      - Booking cancellation (owner before start, admin anytime)
    depends_on:
      - component: AuthComponent
        interaction: Validates token on every request
        style: sync
      - component: RoomComponent
        interaction: Fetches room details and existing bookings
        style: sync
      - component: SchedulingKernel
        interaction: Checks overlap before booking creation
        style: sync
      - component: AuditComponent
        interaction: Logs booking create/cancel events in same transaction
        style: sync
      - component: ConfigComponent
        interaction: Reads business hours for validation
        style: sync
    dependents: []
    external_dependencies:
      - name: PostgreSQL
        kind: database
        purpose: Persists Booking entities; enforces exclusion constraint on (room_id, time_range) and unique constraint on idempotency_key
    entities:
      - name: Booking
        identifier: booking_id
        attributes: [booking_id, room_id, user_id, start_time, end_time, status, idempotency_key, created_at]
        references:
          - entity: Room
            owned_by: RoomComponent
            relationship: Each booking belongs to one room
          - entity: User
            owned_by: AuthComponent
            relationship: Each booking is made by one user

  - name: AvailabilityComponent
    summary: Availability queries — computes room availability for a time range with room details
    behaviour: >
      Queries available rooms for a given UTC time range.
      Validates time range against business hours (rejects out-of-hours with 400).
      Calls SchedulingKernel to compute free/busy per room.
      Enriches results with room details (capacity, location) from RoomComponent.
      Returns list of rooms with available: true/false for the range.
    responsibilities:
      - Availability query endpoint (GET /rooms/availability)
      - Business hours validation on query
      - Room detail enrichment for selection aid
    depends_on:
      - component: AuthComponent
        interaction: Validates token on query
        style: sync
      - component: RoomComponent
        interaction: Fetches room details (capacity, location) for response
        style: sync
      - component: SchedulingKernel
        interaction: Computes availability per room for time range
        style: sync
      - component: ConfigComponent
        interaction: Reads business hours for validation
        style: sync
    dependents: []
    external_dependencies:
      - name: PostgreSQL
        kind: database
        purpose: Queries bookings for availability computation
    entities: []

  - name: AuditComponent
    summary: Audit logging — immutable trail of booking create/cancel events for compliance
    behaviour: >
      Records every booking creation and cancellation with user_id, action, room_id, time_range, timestamp.
      Admin-only read access (paginated).
      Written in same DB transaction as the booking operation (strong consistency).
      No external API — internal component called by BookingComponent.
    responsibilities:
      - Audit event persistence (create/cancel)
      - Admin-only audit log query (paginated)
    depends_on:
      - component: AuthComponent
        interaction: Validates admin token for read access
        style: sync
      - component: BookingComponent
        interaction: Receives audit events from booking operations
        style: sync
    dependents: []
    external_dependencies:
      - name: PostgreSQL
        kind: database
        purpose: Persists AuditLog entities
    entities:
      - name: AuditLog
        identifier: audit_id
        attributes: [audit_id, user_id, action, room_id, start_time, end_time, timestamp]
        references:
          - entity: User
            owned_by: AuthComponent
            relationship: Each audit entry references the acting user
          - entity: Room
            owned_by: RoomComponent
            relationship: Each audit entry references the affected room
          - entity: Booking
            owned_by: BookingComponent
            relationship: Each audit entry correlates to a booking action

  - name: ConfigComponent
    summary: Global configuration — business hours, rate limit settings (read-only for domain components)
    behaviour: >
      Stores and serves global configuration: business hours (days, start/end, timezone),
      rate limit thresholds. Read by SchedulingKernel, BookingComponent, AvailabilityComponent.
      Admin writes via dedicated admin endpoint (US6.1); domain components read-only.
      Cached in memory with TTL; falls back to DB on cache miss.
    responsibilities:
      - Business hours configuration (CRUD admin, read domain)
      - Rate limit configuration (admin)
    depends_on:
      - component: AuthComponent
        interaction: Validates admin token for config writes
        style: sync
    dependents:
      - component: SchedulingKernel
        interaction: Reads business hours for overlap/availability
        style: sync
      - component: BookingComponent
        interaction: Reads business hours for create validation
        style: sync
      - component: AvailabilityComponent
        interaction: Reads business hours for query validation
        style: sync
    external_dependencies:
      - name: PostgreSQL
        kind: database
        purpose: Persists configuration entities
    entities:
      - name: BusinessHoursConfig
        identifier: config_key
        attributes: [config_key, days, start_time, end_time, timezone]
        references: []
      - name: RateLimitConfig
        identifier: config_key
        attributes: [config_key, requests_per_minute, window_seconds]
        references: []
```

---

## Part B — Human-Readable View

### Component Diagram

```mermaid
graph TD
    AuthComponent[AuthComponent\n(User, Token)]
    RoomComponent[RoomComponent\n(Room)]
    SchedulingKernel[SchedulingKernel\n(Overlap, Availability, Business Hours)]
    BookingComponent[BookingComponent\n(Booking)]
    AvailabilityComponent[AvailabilityComponent\n(Query)]
    AuditComponent[AuditComponent\n(AuditLog)]
    ConfigComponent[ConfigComponent\n(BusinessHours, RateLimit)]

    RoomComponent --> AuthComponent
    BookingComponent --> AuthComponent
    AvailabilityComponent --> AuthComponent
    AuditComponent --> AuthComponent

    AvailabilityComponent --> RoomComponent
    BookingComponent --> RoomComponent

    BookingComponent --> SchedulingKernel
    AvailabilityComponent --> SchedulingKernel
    SchedulingKernel --> RoomComponent
    SchedulingKernel --> ConfigComponent

    BookingComponent --> ConfigComponent
    AvailabilityComponent --> ConfigComponent

    BookingComponent --> AuditComponent
    AuditComponent -.-> BookingComponent

    ConfigComponent -.-> AuthComponent
```

### Component Summary

| Component | Purpose | Depends On | Dependents | Entities Owned |
|-----------|---------|------------|------------|----------------|
| AuthComponent | Authentication, identity, roles | — | RoomComponent, BookingComponent, AvailabilityComponent, AuditComponent | User |
| RoomComponent | Room catalog CRUD & queries | AuthComponent | AvailabilityComponent, BookingComponent | Room |
| SchedulingKernel | Overlap detection, availability calc, business hours | RoomComponent, ConfigComponent | BookingComponent, AvailabilityComponent | — |
| BookingComponent | Booking lifecycle (create, view, cancel, list) | AuthComponent, RoomComponent, SchedulingKernel, AuditComponent, ConfigComponent | — | Booking |
| AvailabilityComponent | Room availability queries with details | AuthComponent, RoomComponent, SchedulingKernel, ConfigComponent | — | — |
| AuditComponent | Immutable audit trail for booking events | AuthComponent, BookingComponent | — | AuditLog |
| ConfigComponent | Global config (business hours, rate limits) | AuthComponent | SchedulingKernel, BookingComponent, AvailabilityComponent | BusinessHoursConfig, RateLimitConfig |

### Entity Ownership

| Entity | Owning Component | Identifier | Attributes | References |
|--------|------------------|------------|------------|------------|
| User | AuthComponent | employee_id | employee_id, email, display_name, role, password_hash, refresh_token_hash | — |
| Room | RoomComponent | room_id | room_id, name, capacity, location, status | — |
| Booking | BookingComponent | booking_id | booking_id, room_id, user_id, start_time, end_time, status, idempotency_key, created_at | Room (RoomComponent), User (AuthComponent) |
| AuditLog | AuditComponent | audit_id | audit_id, user_id, action, room_id, start_time, end_time, timestamp | User (AuthComponent), Room (RoomComponent), Booking (BookingComponent) |
| BusinessHoursConfig | ConfigComponent | config_key | config_key, days, start_time, end_time, timezone | — |
| RateLimitConfig | ConfigComponent | config_key | config_key, requests_per_minute, window_seconds | — |

### External Dependencies

| Component | Dependency | Kind | Purpose |
|-----------|------------|------|---------|
| RoomComponent | PostgreSQL | database | Persists Room entities |
| SchedulingKernel | PostgreSQL | database | Executes exclusion constraint check |
| BookingComponent | PostgreSQL | database | Persists Booking; enforces exclusion & unique constraints |
| AvailabilityComponent | PostgreSQL | database | Queries bookings for availability |
| AuditComponent | PostgreSQL | database | Persists AuditLog entities |
| ConfigComponent | PostgreSQL | database | Persists configuration entities |

### Rationale

| Component | Why Separate Building Block |
|-----------|----------------------------|
| AuthComponent | Distinct concern: identity & access. Changes independently (auth providers, token formats). Owned by security team in larger orgs. |
| RoomComponent | Distinct data ownership: room catalog. Admin-only writes, employee reads. Different change rate (rare) vs bookings (frequent). |
| SchedulingKernel | Pure domain logic extracted for reuse. Both Booking and Availability need identical overlap/availability logic — single source of truth. Testable in isolation. |
| BookingComponent | Core business workflow. High change rate (booking rules, cancellation policies). Owns Booking entity lifecycle. |
| AvailabilityComponent | Read-optimized query path. Different scaling needs (high read, no writes). Separates query model from command model. |
| AuditComponent | Compliance concern. Immutable, append-only. Different retention/security requirements. Admin-only access. |
| ConfigComponent | Cross-cutting configuration. Single source for business hours/rate limits. Avoids duplication across components. |

**Alternatives Rejected** (from component-boundary options):
- **Single component (Option A)**: Rejected — mixes auth, scheduling, booking, audit; violates single responsibility; hard to test and scale independently.
- **Two components (Option B)**: Rejected — Auth + everything else still couples scheduling, booking, audit, rooms; overlap logic duplicated or ambiguous ownership.
- **Five components with separate Availability (Option D)**: Rejected — AvailabilityComponent has no entities, minimal logic beyond calling SchedulingKernel + RoomComponent; premature split for workshop scope. Kept SchedulingKernel separate instead for logic reuse.

---

## Component-Boundary Decisions with Trade-offs

### Decision: SchedulingKernel as separate component (vs. embedding in BookingComponent)

- **Option A — Embed in BookingComponent**: Overlap logic lives with booking creation. Simpler (one fewer component), but AvailabilityComponent would duplicate logic or call BookingComponent (wrong direction — query calling command).
- **Option B — Separate SchedulingKernel (chosen)**: Pure logic, no persistence. Both BookingComponent (command) and AvailabilityComponent (query) depend on it. Eliminates duplication, enables unit testing of scheduling rules in isolation, follows CQRS-friendly separation.
- **Recommendation**: Option B. Reversibility: high (can inline later if needed). Trade-off: adds a component, but for workshop scope the clarity of separated scheduling logic outweighs minimal overhead.

### Decision: AuditComponent separate (vs. distributed logging or DB trigger)

- **Option A — Sync call to AuditComponent (chosen)**: Explicit, testable, transactional consistency with booking. AuditComponent owns AuditLog entity.
- **Option B — Event-based async**: Eventual consistency; audit log could lag. Adds infrastructure complexity (message broker) for workshop scope.
- **Option C — DB trigger**: Hidden logic, hard to test, couples audit to schema.
- **Option D — Distributed (each component writes)**: No single owner; audit schema scattered; violates entity ownership rule.
- **Recommendation**: Option A. Reversibility: medium (can switch to async later). Trade-off: synchronous call adds latency, but audit write is fast and in same transaction.

### Decision: ConfigComponent separate (vs. each component reading DB directly)

- **Option A — ConfigComponent (chosen)**: Single source of truth, cacheable, admin CRUD isolated. Domain components don't know config schema.
- **Option B — Direct DB reads**: Components couple to config tables; duplicate cache logic; schema changes ripple.
- **Recommendation**: Option A. Reversibility: high. Trade-off: extra sync call on config read (mitigated by in-memory cache with TTL).