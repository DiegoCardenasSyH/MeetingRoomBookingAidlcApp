# User Stories — Meeting Room Booking System

> **Source**: Personas + Requirements Analysis + User Stories Plan (confirmed)
> **Format**: INVEST-compliant, GWT acceptance criteria, MoSCoW prioritized
> **Traceability**: See `traceability.json` for requirement coverage

---

## Epic 1: Authentication & Identity (Auth)

### US1.1: Employee Login
**As an** Employee  
**I want to** log in with my employee ID or email and password  
**So that** I can access the booking system and make reservations

**Priority**: Must Have  
**Depends on**: —  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC1.1.1**: Given valid credentials (employee ID or email + password), When I POST to `/auth/login`, Then I receive a JWT access token with `sub` = employee ID and `role=employee`
- **AC1.1.2**: Given invalid credentials, When I POST to `/auth/login`, Then I receive HTTP 401 with generic error message
- **AC1.1.3**: Given expired token, When I access a protected endpoint, Then I receive HTTP 401 with token expiry indication

**Traceability**: FR1.1, FR1.2, NFR2.1

---

### US1.2: Admin Login
**As an** Admin  
**I want to** log in with admin credentials  
**So that** I can access admin functions (room management, audit log)

**Priority**: Must Have  
**Depends on**: US1.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC1.2.1**: Given valid admin credentials, When I POST to `/auth/login`, Then I receive a JWT access token with `sub` = admin ID and `role=admin`
- **AC1.2.2**: Given employee credentials, When I access an admin-only endpoint, Then I receive HTTP 403 Forbidden

**Traceability**: FR1.1, FR1.2, NFR2.1, NFR2.2

---

### US1.3: Token Refresh
**As an** Employee/Admin  
**I want to** refresh my access token before it expires  
**So that** I can continue using the system without re-login

**Priority**: Should Have  
**Depends on**: US1.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC1.3.1**: Given a valid refresh token, When I POST to `/auth/refresh`, Then I receive a new access token
- **AC1.3.2**: Given an expired refresh token, When I POST to `/auth/refresh`, Then I receive HTTP 401 and must re-login

**Traceability**: NFR2.1

---

## Epic 2: Room Catalog (Rooms)

### US2.1: View Room List
**As an** Employee  
**I want to** see a list of all meeting rooms with their details  
**So that** I can choose a room that fits my meeting needs

**Priority**: Must Have  
**Depends on**: US1.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC2.1.1**: Given I am authenticated, When I GET `/rooms`, Then I receive a list of rooms with ID, name, capacity, location
- **AC2.1.2**: Given rooms exist, When I GET `/rooms`, Then response includes all active rooms (not deactivated)
- **AC2.1.3**: Given no rooms configured, When I GET `/rooms`, Then I receive empty list (not error)

**Traceability**: FR2.1, FR2.2, FR2.3

---

### US2.2: View Room Details
**As an** Employee  
**I want to** view detailed information for a specific room  
**So that** I can confirm it has the capacity and location I need

**Priority**: Must Have  
**Depends on**: US2.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC2.2.1**: Given a valid room ID, When I GET `/rooms/{id}`, Then I receive room details (ID, name, capacity, location)
- **AC2.2.2**: Given an invalid room ID, When I GET `/rooms/{id}`, Then I receive HTTP 404 Not Found

**Traceability**: FR2.2, FR2.3

---

### US2.3: Admin Creates Room
**As an** Admin  
**I want to** add a new meeting room to the catalog  
**So that** employees can book it

**Priority**: Must Have  
**Depends on**: US1.2  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC2.3.1**: Given valid room data (name, capacity, location), When I POST `/rooms`, Then the room is created and returned with generated ID
- **AC2.3.2**: Given missing required fields, When I POST `/rooms`, Then I receive HTTP 400 with validation errors
- **AC2.3.3**: Given duplicate room name, When I POST `/rooms`, Then I receive HTTP 409 Conflict

**Traceability**: FR2.1, FR2.2, FR2.4

---

### US2.4: Admin Updates Room
**As an** Admin  
**I want to** update room details (name, capacity, location)  
**So that** the catalog stays accurate

**Priority**: Should Have  
**Depends on**: US2.3  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC2.4.1**: Given valid room ID and updated data, When I PUT `/rooms/{id}`, Then the room is updated and returned
- **AC2.4.2**: Given room has active/future bookings, When I try to deactivate it, Then I receive HTTP 409 with explanation (soft-delete only)
- **AC2.4.3**: Given invalid room ID, When I PUT `/rooms/{id}`, Then I receive HTTP 404

**Traceability**: FR2.4, P8 (no delete with active bookings)

---

### US2.5: Admin Deactivates Room
**As an** Admin  
**I want to** deactivate a room (soft delete)  
**So that** it no longer appears in availability but history is preserved

**Priority**: Should Have  
**Depends on**: US2.4  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC2.5.1**: Given a room with no active/future bookings, When I DELETE `/rooms/{id}`, Then the room is marked deactivated and excluded from availability queries
- **AC2.5.2**: Given a room with active/future bookings, When I DELETE `/rooms/{id}`, Then I receive HTTP 409 with list of blocking bookings
- **AC2.5.3**: Deactivated rooms do not appear in GET `/rooms` or availability queries

**Traceability**: FR2.4, P8

---

## Epic 3: Availability Query (Availability)

### US3.1: Check Room Availability for Time Range
**As an** Employee  
**I want to** query which rooms are available for a specific date/time range  
**So that** I can find a free room for my meeting

**Priority**: Must Have  
**Depends on**: US1.1, US2.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC3.1.1**: Given a start/end time in UTC, When I GET `/rooms/availability?start=...&end=...`, Then I receive a list of rooms with `available: true/false` for that range
- **AC3.1.2**: Given a time range outside business hours, When I query availability, Then I receive HTTP 400 with business hours violation error
- **AC3.1.3**: Given a time range spanning business hours edge (e.g., 17:30–18:30), When I query, Then rooms available only for the in-hours portion are marked accordingly (per boundary rule)
- **AC3.1.4**: Response includes room details (capacity, location) to aid selection

**Traceability**: FR3.3, FR3.4, FR4.1, FR4.2, FR4.3, FR4.4

---

### US3.2: Availability Respects Existing Bookings
**As an** Employee  
**I want to** see only truly available rooms (not double-booked)  
**So that** I don't waste time trying to book an occupied room

**Priority**: Must Have  
**Depends on**: US3.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC3.2.1**: Given a room has a booking for 10:00–11:00, When I query availability for 10:30–11:30, Then that room shows `available: false`
- **AC3.2.2**: Given a room has a booking ending at 10:00, When I query availability for 10:00–11:00, Then that room shows `available: true` (adjacent allowed, end-exclusive)
- **AC3.2.3**: Given concurrent booking requests for same room/time, When I query, Then the DB exclusion constraint ensures only one succeeds

**Traceability**: FR3.5, FR3.6, FR4.4, P1 (DB exclusion constraint)

---

## Epic 4: Booking Creation (Booking)

### US4.1: Create Booking
**As an** Employee  
**I want to** book a room for a specific time range  
**So that** I have a guaranteed reservation for my meeting

**Priority**: Must Have  
**Depends on**: US1.1, US3.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC4.1.1**: Given an available room and valid time range (within business hours), When I POST `/bookings` with room_id, start, end, and Idempotency-Key, Then I receive HTTP 201 with booking details (ID, room, time range, user)
- **AC4.1.2**: Given a room is already booked for the requested range, When I POST `/bookings`, Then I receive HTTP 409 with conflicting booking details
- **AC4.1.3**: Given the same Idempotency-Key and payload, When I POST `/bookings` twice, Then the second request returns HTTP 200 with the same booking ID (idempotent)
- **AC4.1.4**: Given the same Idempotency-Key but different payload, When I POST `/bookings`, Then I receive HTTP 409 Conflict
- **AC4.1.5**: Given time range outside business hours, When I POST `/bookings`, Then I receive HTTP 400 with business hours violation

**Traceability**: FR3.1, FR3.2, FR3.3, FR3.4, FR3.5, FR3.7, FR3.8, P3 (idempotency)

---

### US4.2: View Booking Details
**As an** Employee  
**I want to** view the details of my booking  
**So that** I can confirm the room, time, and share with attendees

**Priority**: Must Have  
**Depends on**: US4.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC4.2.1**: Given a valid booking ID I own, When I GET `/bookings/{id}`, Then I receive booking details (room, time range, status, created_at)
- **AC4.2.2**: Given a booking ID I don't own, When I GET `/bookings/{id}`, Then I receive HTTP 403 Forbidden
- **AC4.2.3**: Given an invalid booking ID, When I GET `/bookings/{id}`, Then I receive HTTP 404

**Traceability**: FR1.4, FR7.1

---

### US4.3: List My Bookings
**As an** Employee  
**I want to** see all my upcoming bookings  
**So that** I can manage my schedule and avoid conflicts

**Priority**: Must Have  
**Depends on**: US4.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC4.3.1**: Given I have bookings, When I GET `/bookings`, Then I receive paginated list of my bookings (default page size 20)
- **AC4.3.2**: Given I have no bookings, When I GET `/bookings`, Then I receive empty list
- **AC4.3.3**: Given pagination params, When I GET `/bookings?page=2&limit=10`, Then I receive correct page

**Traceability**: FR1.4, FR7.1, R-08 (missing GET /bookings)

---

### US4.4: Admin Lists All Bookings
**As an** Admin  
**I want to** view all bookings across all users  
**So that** I can monitor usage and troubleshoot

**Priority**: Should Have  
**Depends on**: US1.2, US4.3  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC4.4.1**: Given I am admin, When I GET `/bookings`, Then I receive paginated list of ALL bookings (with user info)
- **AC4.4.2**: Given I am admin, When I GET `/bookings?user_id=...`, Then I receive bookings filtered to that user
- **AC4.4.3**: Given I am employee (not admin), When I GET `/bookings` with user_id filter, Then I receive HTTP 403

**Traceability**: FR1.4, FR7.1, R-08, NFR2.2

---

### US4.5: Booking Rejection Suggests Alternatives (Edge Case)
**As an** Employee  
**I want to** see suggested alternative time slots when my requested room/time is booked  
**So that** I can quickly find a nearby available slot

**Priority**: Could Have  
**Depends on**: US4.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC4.5.1**: Given HTTP 409 on booking creation, When the response includes `suggestions` field, Then it contains up to 3 nearest available slots for the same room
- **AC4.5.2**: Given no alternatives for the same room, When I receive 409, Then suggestions may include other rooms at the same time

**Traceability**: R-05 (boundary), R-08

---

## Epic 5: Booking Cancellation (Cancellation)

### US5.1: Cancel My Booking
**As an** Employee  
**I want to** cancel my own booking  
**So that** the room becomes available for others

**Priority**: Must Have  
**Depends on**: US4.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC5.1.1**: Given a booking I own that hasn't started, When I DELETE `/bookings/{id}`, Then I receive HTTP 200 and the booking is marked cancelled
- **AC5.1.2**: Given a booking that has already started, When I try to cancel, Then I receive HTTP 409 (cannot cancel in-progress meeting)
- **AC5.1.3**: Given a cancelled booking, When I query availability for that time range, Then the room shows `available: true` within 100ms
- **AC5.1.4**: Given a booking I don't own, When I DELETE `/bookings/{id}`, Then I receive HTTP 403

**Traceability**: FR5.1, FR5.2, FR5.3, R-06 (100ms SLA)

---

### US5.2: Admin Override Cancellation
**As an** Admin  
**I want to** cancel any user's booking  
**So that** I can free up rooms for emergencies or no-shows

**Priority**: Must Have  
**Depends on**: US1.2, US5.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC5.2.1**: Given any booking (any user), When I (admin) DELETE `/bookings/{id}`, Then the booking is cancelled and room available
- **AC5.2.2**: Given a booking in progress, When I (admin) DELETE `/bookings/{id}`, Then I receive HTTP 200 (admin can cancel anytime)
- **AC5.2.3**: Audit log records admin cancellation with admin user ID and reason (optional field)

**Traceability**: FR5.4, NFR2.2, R-07 (admin authz model)

---

### US5.3: Cancellation Audit Logging
**As an** Admin  
**I want to** see all booking create/cancel events in the audit log  
**So that** I have a complete history for compliance

**Priority**: Must Have  
**Depends on**: US4.1, US5.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC5.3.1**: Given a booking is created, When I (admin) GET `/audit`, Then the event appears with user ID, timestamp, action=create, room, time range
- **AC5.3.2**: Given a booking is cancelled, When I (admin) GET `/audit`, Then the event appears with user ID, timestamp, action=cancel, room, time range
- **AC5.3.3**: Given I am not admin, When I GET `/audit`, Then I receive HTTP 403
- **AC5.3.4**: Audit log is paginated (default 50 per page)

**Traceability**: FR6.1, FR6.2, FR6.3, NFR2.4, P4

---

## Epic 6: Admin & Audit (Admin/Audit)

### US6.1: Configure Business Hours
**As an** Admin  
**I want to** configure global business hours (days, start/end time, timezone)  
**So that** bookings respect company working hours

**Priority**: Should Have  
**Depends on**: US1.2  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC6.1.1**: Given valid config (days, start, end, timezone), When I PUT `/config/business-hours`, Then business hours are updated
- **AC6.1.2**: Given invalid timezone, When I PUT `/config/business-hours`, Then I receive HTTP 400
- **AC6.1.3**: Default business hours: Mon-Fri 08:00–18:00 in organization's configured timezone (R-02)

**Traceability**: FR3.4, FR4.4, R-02

---

### US6.2: Rate Limiting Enforcement
**As a** System  
**I want to** enforce rate limits on booking endpoints  
**So that** the system is protected from abuse and DoS

**Priority**: Should Have  
**Depends on**: US1.1  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC6.2.1**: Given 11 requests/minute from same user (JWT sub), When the 11th request hits a booking endpoint, Then I receive HTTP 429 with Retry-After header
- **AC6.2.2**: Given burst of 5 rapid requests, When they exceed the minute limit, Then excess requests receive HTTP 429
- **AC6.2.3**: Rate limit resets cleanly each minute window

**Traceability**: NFR2.3, R-11

---

### US6.3: TLS Enforcement
**As a** System  
**I want to** enforce HTTPS for all API traffic  
**So that** data in transit is encrypted

**Priority**: Must Have  
**Depends on**: —  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC6.3.1**: Given an HTTP request, When it reaches the API, Then it is redirected to HTTPS (301) or rejected (400)
- **AC6.3.2**: Given HTTPS request with TLS < 1.2, When it reaches the API, Then it is rejected
- **AC6.3.3**: Security headers present on all responses: CSP, HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy

**Traceability**: NFR2.7, R-12

---

### US6.4: Parameterized Queries / ORM Only
**As a** System  
**I want to** use only parameterized queries or ORM for database access  
**So that** SQL injection is prevented

**Priority**: Must Have  
**Depends on**: —  
**INVEST**: Independent, Valuable, Testable, Small

**Acceptance Criteria**:
- **AC6.4.1**: Code review confirms zero string concatenation in SQL queries
- **AC6.4.2**: All database access uses ORM or parameterized queries
- **AC6.4.3**: SAST scan (CodeQL/Semgrep) passes with zero SQL injection findings

**Traceability**: NFR2.6, P1, S7

---

## Out of Scope Stories (Explicit)

| Story | Reason |
|-------|--------|
| Recurring meetings | Explicitly OUT per CON3, FR3.9 |
| Notifications (email, in-app, webhook) | Explicitly OUT per CON9 |
| Waitlist for booked rooms | Explicitly OUT per CON7 |
| Mobile/native apps | Explicitly OUT per CON4 |
| Room equipment booking | Explicitly OUT per CON5 |
| Visitor/external guest booking | Explicitly OUT per CON6 |
| Multi-tenancy | Explicitly OUT per CON1 |
| Reporting/analytics dashboards | Explicitly OUT |

---

## Story Summary

| Epic | Must Have | Should Have | Could Have | Won't Have | Total |
|------|-----------|-------------|------------|------------|-------|
| 1. Auth | 2 | 1 | 0 | 0 | 3 |
| 2. Rooms | 2 | 2 | 0 | 0 | 4 |
| 3. Availability | 2 | 0 | 0 | 0 | 2 |
| 4. Booking | 3 | 1 | 1 | 0 | 5 |
| 5. Cancellation | 3 | 0 | 0 | 0 | 3 |
| 6. Admin/Audit | 2 | 2 | 0 | 0 | 4 |
| **Total** | **14** | **6** | **1** | **0** | **21** |

**First Unit (Walking Skeleton)**: US1.1, US2.1, US3.1, US4.1, US5.1 (5 stories — auth → availability → book → cancel)