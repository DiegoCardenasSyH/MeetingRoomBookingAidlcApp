# Unit-Story Map — Meeting Room Booking System

> **Source**: User Stories (21 stories), Unit-of-work.md (5 units)
> **Scope**: Every story mapped to implementing Unit(s); `Reached through` for library/spec/packaging-only rows

---

## Story-to-Unit Mapping

| Story ID | Title | Unit(s) | Directory | Reached Through |
|----------|-------|---------|-----------|-----------------|
| **US1.1** | Employee Login | U1 | `u1-auth` | existing: `/login` (E1) |
| **US1.2** | Admin Login | U1 | `u1-auth` | existing: `/admin/login` (A1) |
| **US1.3** | Token Refresh | U1 | `u1-auth` | interface: called by client before expiry |
| **US2.1** | View Room List | U2 | `u2-room` | existing: `/rooms` (E2) |
| **US2.2** | View Room Details | U2 | `u2-room` | existing: `/rooms/{id}` (E2) |
| **US2.3** | Admin Creates Room | U2 | `u2-room` | existing: `/admin/rooms/new` (A3) |
| **US2.4** | Admin Updates Room | U2 | `u2-room` | existing: `/admin/rooms` (A2) inline edit |
| **US2.5** | Admin Deactivates Room | U2 | `u2-room` | existing: `/admin/rooms` (A2) delete |
| **US3.1** | Check Room Availability | U4 | `u4-booking` | existing: `/rooms/availability` (E3) |
| **US3.2** | Availability Respects Bookings | U4 | `u4-booking` | existing: `/rooms/availability` (E3) |
| **US4.1** | Create Booking | U4 | `u4-booking` | existing: `/bookings/new` (E4) |
| **US4.2** | View Booking Details | U4 | `u4-booking` | existing: `/bookings/{id}` (E6) |
| **US4.3** | List My Bookings | U4 | `u4-booking` | existing: `/bookings` (E5) |
| **US4.4** | Admin Lists All Bookings | U4 | `u4-booking` | existing: `/admin/bookings` (A4) |
| **US4.5** | Booking Rejection Suggests Alternatives | U4 | `u4-booking` | existing: 409 response from `/bookings` |
| **US5.1** | Cancel My Booking | U4 | `u4-booking` | existing: `/bookings/{id}/cancel` (E7) |
| **US5.2** | Admin Override Cancellation | U4 | `u4-booking` | existing: `/admin/bookings` (A4) cancel |
| **US5.3** | Cancellation Audit Logging | U5 | `u5-audit` | existing: `/admin/audit` (A5) |
| **US6.1** | Configure Business Hours | U4 | `u4-booking` | existing: `/admin/settings/business-hours` (A6) |
| **US6.2** | Rate Limiting Enforcement | U1 | `u1-auth` | infrastructure: API Gateway middleware |
| **US6.3** | TLS Enforcement | U1 | `u1-auth` | infrastructure: reverse proxy / load balancer |
| **US6.4** | Parameterized Queries / ORM Only | U1 | `u1-auth` | code review + SAST scan (cross-cutting) |

---

## Cross-Cutting Stories (Multiple Units)

| Story ID | Units | Notes |
|----------|-------|-------|
| **US6.2** | U1 (config), infra (enforcement) | ConfigComponent in U4 stores rate limit config; API Gateway enforces |
| **US6.3** | U1 (config), infra (enforcement) | TLS at reverse proxy; security headers in U1 middleware |

---

## Stories with Only Library/Spec/Packaging Units → `Reached Through`

| Story ID | Unit(s) | Reached Through |
|----------|---------|-----------------|
| **US3.1** | U3 (library) + U4 | U4 (`service`) builds the endpoint; U3 provides pure logic |
| **US3.2** | U3 (library) + U4 | U4 builds the endpoint; U3 provides overlap logic |
| **US4.1** | U3 (library) + U4 | U4 builds the endpoint; U3 provides overlap check |
| **US4.5** | U3 (library) + U4 | U4 builds the endpoint; U3 provides alternative slot logic |
| **US5.1** | U3 (library) + U4 | U4 builds the endpoint; U3 validates business hours |

**Note**: All stories above have at least one `service` unit (U4) that builds a user-facing endpoint/command. No story maps *only* to `library` units.

---

## Reached Through — Default Answer

**For all stories**: `Reached through: existing: <screen from mockups.md>`

Every story maps to at least one `service` unit that builds a screen, endpoint, or command from the refined mockups:
- Employee stories → Employee portal screens (E1–E7)
- Admin stories → Admin dashboard screens (A1–A7)

---

## Implementation Order Within Units

### U1: AuthUnit (`u1-auth`)
1. User entity + repository + password hashing
2. `POST /auth/login` → JWT access + refresh tokens
3. `AuthComponent.validateToken(token)` middleware
4. `POST /auth/refresh` → token rotation
5. Admin role extraction + 403 on employee → admin endpoint
6. Rate limit config storage (ConfigComponent) — enforcement at Gateway
7. TLS/security headers — infrastructure (reverse proxy)

### U2: RoomUnit (`u2-room`)
1. Room entity + repository
2. Admin: `POST /rooms`, `PUT /rooms/{id}`, `DELETE /rooms/{id}` (soft-delete)
3. Employee: `GET /rooms`, `GET /rooms/{id}`
4. Room seed script (5-10 rooms at deploy)
5. `RoomComponent.getRooms()` + `getBookings()` for U4 integration

### U3: SchedulingUnit (`u3-scheduling`) — **TDD First**
1. Business hours validation (configurable days, times, timezone)
2. Overlap detection: `tsrange` intersection logic
3. Availability computation: free/busy per room for time range
4. Adjacent booking semantics (end-exclusive)
5. Config injection (BusinessHoursConfig from U4)
6. 100% unit test coverage (pure functions)

### U4: BookingUnit (`u4-booking`) — **Walking Skeleton First**
**Phase 1: Skeleton (mocks U2)**
1. Booking entity + repo + **DB exclusion constraint** on `(room_id, tsrange)` + **unique constraint** on `idempotency_key`
2. SchedulingUnit integration (build-time link)
3. `POST /bookings` — create with idempotency, overlap check via U3, audit via U5 (same TX)
4. `DELETE /bookings/{id}` — cancel (owner/admin), audit, immediate slot release
5. Mock RoomUnit: in-memory room data for availability + booking

**Phase 2: Real Integration**
6. Replace mocks with real U2 RoomUnit calls
7. `GET /rooms/availability` — real room details from U2, computation via U3
8. `GET /bookings`, `GET /bookings/{id}` — list/detail with pagination
9. Admin: `GET /bookings` (all), `DELETE /bookings/{id}` (override)
10. Config: `PUT /config/business-hours`, `GET /config/rate-limit`
11. Alternative suggestions on 409 (U3 logic)

### U5: AuditUnit (`u5-audit`)
1. AuditLog entity + repository (append-only, no update/delete)
2. `AuditComponent.logEvent(event)` — sync call from U4 (same TX)
3. `GET /audit` — paginated, filterable (admin only, U1 auth)
4. Integration test: booking create/cancel → audit entry in same TX

---

## Coverage Verification

| Upstream ID | Status | Target Unit(s) |
|-------------|--------|----------------|
| US1.1 | OK | U1 |
| US1.2 | OK | U1 |
| US1.3 | OK | U1 |
| US2.1 | OK | U2 |
| US2.2 | OK | U2 |
| US2.3 | OK | U2 |
| US2.4 | OK | U2 |
| US2.5 | OK | U2 |
| US3.1 | OK | U4 (+U3) |
| US3.2 | OK | U4 (+U3) |
| US4.1 | OK | U4 (+U3) |
| US4.2 | OK | U4 |
| US4.3 | OK | U4 |
| US4.4 | OK | U4 |
| US4.5 | OK | U4 (+U3) |
| US5.1 | OK | U4 (+U5) |
| US5.2 | OK | U4 |
| US5.3 | OK | U5 (+U4) |
| US6.1 | OK | U4 |
| US6.2 | OK | U1 (+infra) |
| US6.3 | OK | U1 (+infra) |
| US6.4 | OK | All (cross-cutting) |

**All 21 stories covered.** No `GAP` rows. No story maps only to `library`/`spec`/`packaging` without a `service` unit.