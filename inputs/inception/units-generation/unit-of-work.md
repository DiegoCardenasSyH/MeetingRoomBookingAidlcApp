# Units of Work — Meeting Room Booking System

> **Source**: Domain Design (7 components), User Stories (21 stories), Units Generation Questions (confirmed)
> **Scope**: 5 Units of Work, monolithic deployment, walking skeleton = BookingUnit (with mocks)

---

## Unit Definitions

| Unit ID | Directory | Name | Kind | Description | Complexity |
|---------|-----------|------|------|-------------|------------|
| **U1** | `u1-auth` | AuthUnit | `service` | Authentication & authorization — JWT issuance, validation, role extraction, token refresh | M |
| **U2** | `u2-room` | RoomUnit | `service` | Room catalog management — CRUD (admin), queries (employee), room details for availability | S |
| **U3** | `u3-scheduling` | SchedulingUnit | `library` | Pure scheduling logic — overlap detection, availability calculation, business hours enforcement (no runtime, consumed at build time) | S |
| **U4** | `u4-booking` | BookingUnit | `service` | Core booking flow — availability queries, booking creation/cancellation/listing, configuration (business hours, rate limits) | L |
| **U5** | `u5-audit` | AuditUnit | `service` | Immutable audit trail — booking create/cancel events, admin-only query, compliance | M |

---

## Unit Responsibilities

### U1: AuthUnit (`service`)
**Owns**: AuthComponent (User entity)
**Delivers**:
- `POST /auth/login` — employee/admin login → JWT access + refresh tokens
- `POST /auth/refresh` — token refresh
- `AuthComponent.validateToken(token)` — sync call for all protected endpoints
- User identity management (employee_id, display_name, role, password_hash)
**Deployment**: Part of monolith; no separate deploy
**Constraints**: Must be available before any other unit functions; holds signing keys

---

### U2: RoomUnit (`service`)
**Owns**: RoomComponent (Room entity)
**Delivers**:
- `GET /rooms` — list all active rooms (employee)
- `GET /rooms/{id}` — room details (employee)
- `POST /rooms` — create room (admin)
- `PUT /rooms/{id}` — update room (admin)
- `DELETE /rooms/{id}` — soft-delete/deactivate room (admin)
- `RoomComponent.getRooms()` — sync call for AvailabilityComponent
- `RoomComponent.getBookings(roomId, start, end)` — sync call for SchedulingUnit/BookingUnit
**Deployment**: Part of monolith
**Constraints**: Room data seeded at deploy; admin-only writes

---

### U3: SchedulingUnit (`library`)
**Owns**: SchedulingKernel (no entities)
**Delivers** (build-time dependency, no runtime):
- `SchedulingKernel.checkOverlap(roomId, start, end)` → `Conflict | null`
- `SchedulingKernel.computeAvailability(roomIds, start, end)` → `RoomAvailability[]`
- `SchedulingKernel.validateBusinessHours(start, end)` → `Valid | Error`
- Business hours logic (configurable days, times, timezone)
- Adjacent booking semantics (end-exclusive)
**Deployment**: No runtime — consumed by BookingUnit and AvailabilityComponent (inside BookingUnit) at compile/build time
**Constraints**: Pure functions, no side effects, no DB calls (receives data from callers), fully unit-testable

---

### U4: BookingUnit (`service`) — **Walking Skeleton Unit**
**Owns**: BookingComponent (Booking entity), AvailabilityComponent (no entities), ConfigComponent (BusinessHoursConfig, RateLimitConfig)
**Delivers**:
- `GET /rooms/availability?start=...&end=...` — availability query with room details (capacity, location)
- `POST /bookings` — create booking (idempotent via Idempotency-Key header)
- `GET /bookings` — list my bookings (paginated, employee) / all bookings (admin)
- `GET /bookings/{id}` — booking detail (owner or admin)
- `DELETE /bookings/{id}` — cancel booking (owner before start, admin anytime)
- `PUT /config/business-hours` — configure business hours (admin)
- `GET /config/rate-limit` — view rate limit config (admin)
- Calls SchedulingUnit (build-time) for overlap/availability/business-hours
- Calls RoomUnit (runtime) for room details & existing bookings
- Calls AuthUnit (runtime) for token validation on every request
- Calls AuditUnit (runtime, same transaction) for audit logging
**Deployment**: Part of monolith; **first unit in walking skeleton**
**Walking Skeleton Notes**: For skeleton demo, RoomUnit and AvailabilityComponent room enrichment are **mocked** — BookingUnit uses in-memory room data and stub availability. Full RoomUnit integration in later unit.
**Constraints**: Idempotency via DB unique constraint; overlap prevention via SchedulingUnit + DB exclusion constraint; audit in same transaction

---

### U5: AuditUnit (`service`)
**Owns**: AuditComponent (AuditLog entity)
**Delivers**:
- `AuditComponent.logEvent(event)` — sync call from BookingUnit (same DB transaction)
- `GET /audit` — paginated audit log (admin only, filterable by action/user/room/date)
**Deployment**: Part of monolith
**Constraints**: Immutable, append-only; strong consistency with booking operations; admin-only read

---

## Implementation Notes & Constraints

| Unit | Key Constraints | Implementation Order (within unit) |
|------|-----------------|-----------------------------------|
| U1 AuthUnit | Signing key management; token expiry/refresh; rate limiting on auth endpoints | 1. User entity + repo, 2. Login + JWT issuance, 3. Token validation middleware, 4. Refresh token rotation |
| U2 RoomUnit | Soft-delete with booking conflict check; seeded data at deploy | 1. Room entity + repo, 2. Admin CRUD endpoints, 3. Employee query endpoints, 4. Seed script |
| U3 SchedulingUnit | Pure functions; zero dependencies; 100% unit test coverage (TDD) | 1. Business hours validation, 2. Overlap detection (tsrange), 3. Availability computation, 4. Config injection |
| U4 BookingUnit | **Walking skeleton first**; idempotency key unique constraint; DB exclusion constraint (room_id, tsrange); audit in same transaction; mocked Room/Availability for skeleton | 1. Booking entity + repo + exclusion constraint, 2. SchedulingUnit integration, 3. Booking create (with mock room/avail), 4. Booking list/detail, 5. Cancel + audit, 6. Availability endpoint (with mock), 7. Config endpoints, 8. Replace mocks with real RoomUnit calls |
| U5 AuditUnit | Same-transaction audit; admin-only; pagination; immutable | 1. AuditLog entity + repo, 2. logEvent sync call, 3. Admin query endpoint, 4. Integration with BookingUnit transaction |

---

## Deployment Model

**Monolithic** — All 5 units compile into a single deployable artifact (e.g., single JAR, Docker image, or binary). Units are logical boundaries only; no network calls between units at runtime (in-process function calls).

- U3 (SchedulingUnit) is a library — linked at build time, no separate deploy
- U1, U2, U4, U5 are services in the monolith — share DB connection pool, in-process calls
- Future: Units can be extracted to separate services (AuthUnit, AuditUnit most likely) without code changes to business logic

---

## Complexity Estimates

| Unit | Relative Complexity | Rationale |
|------|---------------------|-----------|
| U1 AuthUnit | **M** | Standard auth flow; JWT, refresh, role extraction; security-sensitive |
| U2 RoomUnit | **S** | Simple CRUD; seeded data; minimal business logic |
| U3 SchedulingUnit | **S** | Pure logic; no I/O; but critical correctness (overlap prevention) |
| U4 BookingUnit | **L** | Core domain; multiple endpoints; transactional integrity; walking skeleton; mocks → real integration |
| U5 AuditUnit | **M** | Simple append-only; but transactional coupling with BookingUnit; compliance requirements |