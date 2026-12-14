# Requirements — Meeting Room Booking System

> **Source**: Project description + Requirements Analysis interview answers
> **Traceability**: See `traceability.json` for requirement IDs

---

## Intent Analysis

**Goal**: Enable employees to book meeting rooms without manual schedule coordination via chat, preventing double-bookings and allowing self-service cancellation.

**Core value proposition**: Self-service room booking with guaranteed no-overlap, replacing ad-hoc chat coordination.

**Success criteria (pilot)**:
1. Find an available room
2. Book it (room, date, time, requester)
3. Cancel it (freeing the slot)
4. System rejects overlapping booking attempts

---

## Functional Requirements

### FR1: User Authentication & Identity
- **FR1.1**: System shall authenticate API requests via JWT/session tokens (minimal auth in v1)
- **FR1.2**: System shall issue access tokens on login (username/password or employee ID)
- **FR1.3**: Booking records shall store user ID + display name
- **FR1.4**: Only authenticated users may create, view, or cancel bookings

### FR2: Room Management
- **FR2.1**: System shall provide a room catalog seeded at deploy time (static configuration)
- **FR2.2**: Each room shall have: room ID, name, capacity, location (floor/building)
- **FR2.3**: Rooms shall be queryable via API (list all, get by ID)
- **FR2.4**: Room management (CRUD) deferred to admin tooling / future versions

### FR3: Booking Creation
- **FR3.1**: Authenticated users shall create bookings specifying: room ID, start time, end time
- **FR3.2**: Start/end times shall be arbitrary minute precision (not slot-based)
- **FR3.3**: All times stored and processed in UTC; clients convert to/from local time
- **FR3.4**: System shall reject booking if time range violates global business hours (configurable, default Mon-Fri 08:00–18:00)
- **FR3.5**: System shall reject booking if room has overlapping booking (DB-level unique constraint on room_id + time range)
- **FR3.6**: Adjacent bookings allowed (end time exclusive: 10:00 end ≠ 10:00 start overlap)
- **FR3.7**: On conflict, return HTTP 409 with conflicting booking details
- **FR3.8**: Booking creation shall be idempotent via client-provided idempotency key
- **FR3.9**: Recurring meetings explicitly OUT of scope for v1

### FR4: Availability Query
- **FR4.1**: Users shall query room availability for a given time range
- **FR4.2**: Response shall list rooms with boolean available/unavailable for the requested range
- **FR4.3**: Response shall include room details (capacity, location) to aid selection
- **FR4.4**: Query shall respect business hours filter

### FR5: Booking Cancellation
- **FR5.1**: Booking owner (creator) shall cancel their own bookings
- **FR5.2**: No restrictions on cancellation before meeting start time
- **FR5.3**: Cancelled slots immediately available for new bookings
- **FR5.4**: Admins may cancel any booking (override)

### FR6: Audit Logging
- **FR6.1**: System shall log every booking create/cancel event
- **FR6.2**: Log entries shall include: user ID, timestamp, action, room ID, time range
- **FR6.3**: Audit log accessible to admins only

### FR7: API Design
- **FR7.1**: RESTful JSON API with endpoints:
  - `GET /rooms` — list rooms
  - `GET /rooms/{id}` — room details
  - `GET /rooms/availability?start=...&end=...` — availability query
  - `POST /bookings` — create booking (with idempotency key header)
  - `GET /bookings/{id}` — get booking details
  - `DELETE /bookings/{id}` — cancel booking
- **FR7.2**: No bulk operations in v1

---

## Non-Functional Requirements

### NFR1: Performance
- **NFR1.1**: Availability query p95 < 200ms for 100 rooms
- **NFR1.2**: Booking creation p95 < 500ms including overlap check
- **NFR1.3**: Support 50 concurrent users without errors (pilot scale)

### NFR2: Security (aligned with DevSecOps affirmed rules)
- **NFR2.1**: All API endpoints require authentication (JWT/session)
- **NFR2.2**: Authorization: only booking owner or admin can cancel
- **NFR2.3**: Rate limiting: 10 req/min/user on booking endpoints
- **NFR2.4**: Audit logging on all booking actions (create/cancel)
- **NFR2.5**: No stack traces exposed to clients
- **NFR2.6**: Parameterized queries / ORM only (no SQL concatenation)
- **NFR2.7**: Security headers: CSP, HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy

### NFR3: Reliability
- **NFR3.1**: Zero data loss on system restart (DB persistence)
- **NFR3.2**: DB unique constraint enforces overlap prevention at storage layer

### NFR4: Data Retention
- **NFR4.1**: Booking history retained indefinitely (configurable in future)

---

## Constraints

- **CON1**: Single organization (no multi-tenancy in v1)
- **CON2**: No external calendar integration (Google, Outlook, CalDAV) — v1 only
- **CON3**: No recurring meetings — v1 only
- **CON4**: No mobile/native clients — web/API only
- **CON5**: No room equipment booking as separate resources
- **CON6**: No visitor/external guest booking
- **CON7**: No waitlist for fully booked rooms
- **CON8**: Tech stack undecided (deferred to Contract Design)
- **CON9**: No notifications in v1 (client polls/refreshes)

---

## Assumptions

- **ASM1**: Company has ~5-10 meeting rooms for pilot
- **ASM2**: Employees have access to web application or API client
- **ASM3**: Business hours are consistent across rooms (global config)
- **ASM4**: User directory / identity source exists for authentication
- **ASM5**: Pilot success measured by manual testing of 4 criteria, not automated load test

---

## Open Questions

- **OQ1**: Exact business hours configuration (timezone, holidays) — to be configured at deploy
- **OQ2**: Admin user provisioning mechanism — deferred to deployment
- **OQ3**: Database technology choice — deferred to Contract Design
- **OQ4**: Deployment target (cloud, on-prem, k8s) — deferred to Infrastructure Design

---

## Out of Scope (Explicit)

- External calendar integration
- Recurring meetings
- Mobile/native applications
- Room equipment as bookable resources
- Visitor/external guest booking
- Waitlist / queue for booked rooms
- Notifications (email, in-app, webhook)
- Multi-tenancy
- Reporting / analytics dashboards