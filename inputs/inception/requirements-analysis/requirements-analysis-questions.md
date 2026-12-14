# Requirements Analysis Questions — Meeting Room Booking System

> **Instructions**: Answer by editing the `[Answer]:` tags (replace with your choice letter + text) or discuss with the conductor.
>
> **Source**: Project description + affirmed team practices (GitHub Flow, TDD for domain, 80% line coverage, etc.)

---

## 1. User Authentication & Identity

**Context**: The system needs to know "who made the booking" and "who can cancel" (only the booking owner). No authentication system is described.

**Question A**: How should user identity be handled in v1?

```
A. Simple user ID/header — clients pass a user ID (e.g., employee ID, email) in a header; no auth server
B. Mock authentication — hardcoded test users for development; real auth deferred to later
C. JWT/session-based auth — implement minimal auth (login, token) in v1
D. External identity provider — integrate with company SSO (Okta, Azure AD, etc.)
E. Custom — describe your approach
```

[Answer]: C. JWT/session-based auth — implement minimal auth (login, token) in v1

**Question B**: What user information should a booking record store?

```
A. User ID only (e.g., employee number or email)
B. User ID + display name
C. User ID + name + department/team
D. Full user profile reference (link to user service)
E. Custom — describe
```

[Answer]: B. User ID + display name

---

## 2. Room Management

**Context**: Employees need to "check which rooms are available." This implies a room catalog. How are rooms created and managed?

**Question A**: How are meeting rooms created and managed in v1?

```
A. Static seed data — rooms defined in config/code at deploy time (e.g., 5-10 rooms hardcoded)
B. Admin API — CRUD endpoints for rooms (create, read, update, deactivate) accessible to admins
C. Self-service — any employee can add rooms (not recommended for shared resource)
D. External system — rooms come from facilities management system (deferred)
E. Custom — describe
```

[Answer]: A. Static seed data — rooms defined in config/code at deploy time (e.g., 5-10 rooms hardcoded)

**Question B**: What room attributes are needed for booking?

```
A. Room ID + name only
B. Room ID, name, capacity, location (floor/building)
C. Room ID, name, capacity, location, equipment (projector, whiteboard, VC)
D. Room ID, name, capacity, location, equipment, availability schedule (business hours)
E. Custom — describe
```

[Answer]: B. Room ID, name, capacity, location (floor/building)

---

## 3. Booking Time Model

**Context**: Bookings have "date, time" and must prevent overlaps. Need to clarify the time granularity and model.

**Question A**: What time granularity should bookings support?

```
A. 30-minute slots (e.g., 09:00, 09:30, 10:00) — fixed grid
B. 15-minute slots — finer granularity
C. Arbitrary start/end times — any minute (e.g., 09:07–10:23)
D. Hourly slots only — simpler but less flexible
E. Custom — describe
```

[Answer]: C. Arbitrary start/end times — any minute (e.g., 09:07–10:23)

**Question B**: Should bookings support recurring meetings in v1?

```
A. No — single bookings only (recurring deferred to v2)
B. Yes — daily/weekly/monthly recurrence with end date
C. Yes — simple weekly recurrence only
D. Custom — describe
```

[Answer]: A. No — single bookings only (recurring deferred to v2)

**Question C**: What timezone handling is needed?

```
A. All times in UTC — clients convert to/from local time
B. Server timezone — all bookings in server's configured timezone
C. Per-room timezone — rooms have timezone; bookings stored in room's TZ
D. User timezone — bookings stored in user's timezone; converted for overlap check
E. Custom — describe
```

[Answer]: A. All times in UTC — clients convert to/from local time

---

## 4. Business Hours & Constraints

**Context**: Real meeting rooms have operating hours. The project doesn't mention this.

**Question**: Should the system enforce business hours for bookings?

```
A. No — 24/7 bookings allowed (simplest for v1)
B. Yes — global business hours (e.g., 08:00–18:00 Mon-Fri) configurable
C. Yes — per-room business hours (some rooms 24/7, others restricted)
D. Yes — per-room + holiday calendar integration
E. Custom — describe
```

[Answer]: B. Yes — global business hours (e.g., 08:00–18:00 Mon-Fri) configurable

---

## 5. Booking Conflict Resolution

**Context**: "System must prevent two bookings from overlapping in the same room." Need to clarify edge cases.

**Question A**: How should adjacent bookings be treated (one ends at 10:00, another starts at 10:00)?

```
A. Allowed — end time is exclusive (10:00 end ≠ 10:00 start overlap)
B. Rejected — end time is inclusive (no back-to-back without gap)
C. Configurable — global setting for exclusive/inclusive
D. Custom — describe
```

[Answer]: A. Allowed — end time is exclusive (10:00 end ≠ 10:00 start overlap)

**Question B**: What happens when a booking request overlaps an existing booking?

```
A. Return 409 Conflict with details of conflicting booking
B. Return 409 Conflict + suggest nearest available slots
C. Queue the request — notify when room frees up
D. Custom — describe
```

[Answer]: A. Return 409 Conflict with details of conflicting booking

---

## 6. Cancellation Rules

**Context**: "Allow the person who booked to cancel to free up that time slot."

**Question A**: Are there any restrictions on cancellation?

```
A. No restrictions — owner can cancel anytime before meeting starts
B. Minimum notice — e.g., must cancel ≥15 min before start
C. No cancellation after meeting started — only before start time
D. Admin override — admins can cancel any booking anytime
E. Custom — describe
```

[Answer]: A. No restrictions — owner can cancel anytime before meeting starts

**Question B**: What happens to the time slot after cancellation?

```
A. Immediately available for new bookings
B. Held for a buffer period (e.g., 5 min) before reuse
C. Requires manual confirmation before reuse
D. Custom — describe
```

[Answer]: A. Immediately available for new bookings

---

## 7. Availability Query

**Context**: Employees "check which rooms are available."

**Question A**: What should the availability query return?

```
A. List of rooms with boolean available/unavailable for the requested time range
B. List of rooms with their next available slot
C. List of rooms with all free time slots in the requested day/range
D. Calendar view — grid of rooms × time slots showing booked/free
E. Custom — describe
```

[Answer]: A. List of rooms with boolean available/unavailable for the requested time range

**Question B**: Should availability show room details (capacity, equipment) to help choose?

```
A. Yes — include capacity, location, equipment in availability response
B. No — just room name + availability; details via separate endpoint
C. Summary only — name + capacity; full details on demand
D. Custom — describe
```

[Answer]: A. Yes — include capacity, location, equipment in availability response

---

## 8. Concurrency & Race Conditions

**Context**: Multiple users may try to book the same room simultaneously. Team practices mandate DB-level overlap prevention (P1).

**Question**: How should concurrent booking requests for the same room/time be handled?

```
A. First request wins — DB unique constraint rejects others (simplest, per P1)
B. Optimistic locking — version check on room; retry on conflict
C. Pessimistic locking — SELECT FOR UPDATE on room during booking
D. Queue with position — requests queued; user notified of position
E. Custom — describe
```

[Answer]: A. First request wins — DB unique constraint rejects others (simplest, per P1)

---

## 9. Audit & History

**Context**: Team practices mandate audit logging for booking create/cancel/modify (P4).

**Question A**: What audit information should be captured per booking event?

```
A. User ID, timestamp, action (create/cancel), room, time range
B. Above + booking ID, IP address, user agent
C. Above + correlation ID for tracing, previous state (for modify)
D. Full event sourcing — every state change as immutable event
E. Custom — describe
```

[Answer]: A. User ID, timestamp, action (create/cancel), room, time range

**Question B**: Who can view audit history?

```
A. Only admins — full audit log access
B. Booking owner — can see history of their own bookings
C. Room managers — can see history for their rooms
D. All employees — transparent booking history
E. Custom — describe
```

[Answer]: A. Only admins — full audit log access

---

## 10. Notifications (v1 Scope)

**Context**: Not mentioned in requirements but often expected.

**Question**: Should v1 include any notifications?

```
A. No notifications in v1 — purely API-based, client polls or refreshes
B. Email confirmation on booking creation and cancellation
C. In-app notifications (toast/bell icon) — requires frontend
D. Webhook callbacks — for integration with chat/calendar later
E. Custom — describe
```

[Answer]: A. No notifications in v1 — purely API-based, client polls or refreshes

---

## 11. Multi-tenancy / Organizations

**Context**: "In the company" — single company or multiple?

**Question**: Is this system for a single organization or multi-tenant?

```
A. Single organization — one company, all rooms/users in same tenant
B. Multi-tenant — multiple companies isolated; each has own rooms/users
C. Single org with departments — rooms/users grouped by department
D. Custom — describe
```

[Answer]: A. Single organization — one company, all rooms/users in same tenant

---

## 12. API Design Preferences

**Context**: Tech stack not yet decided (deferred to Contract Design), but API style affects requirements.

**Question A**: What API style should the booking system expose?

```
A. RESTful JSON — standard CRUD endpoints (GET /rooms, POST /bookings, DELETE /bookings/{id})
B. GraphQL — single endpoint, flexible queries for availability
C. gRPC — internal service-to-service; REST gateway for external
D. Custom — describe
```

[Answer]: A. RESTful JSON — standard CRUD endpoints (GET /rooms, POST /bookings, DELETE /bookings/{id})

**Question B**: Should the API support bulk operations?

```
A. No — single create/cancel per request
B. Yes — bulk availability check for multiple rooms/times
C. Yes — bulk booking creation (e.g., recurring series as single request)
D. Custom — describe
```

[Answer]: A. No — single create/cancel per request

---

## 13. Data Retention & Cleanup

**Context**: Not mentioned but relevant for production.

**Question**: How long should booking history be retained?

```
A. Indefinite — keep all history forever
B. Configurable retention — e.g., 1 year default, admin adjustable
C. Archive old bookings — move to cold storage after 90 days
D. GDPR/compliance driven — delete on user request or after legal retention
E. Custom — describe
```

[Answer]: A. Indefinite — keep all history forever

---

## 14. Pilot Success Criteria Validation

**Context**: "Consideraremos que el piloto funciona si una persona puede encontrar una sala libre, reservarla y cancelarla, y si el sistema rechaza un segundo intento de reservar esa sala en un horario que se solape."

**Question**: Are there any additional pilot success criteria not mentioned?

```
A. No — the four criteria listed are complete for pilot
B. Yes — add: response time < 200ms for availability query
C. Yes — add: support 50 concurrent users without errors
D. Yes — add: zero data loss on system restart
E. Custom — describe
```

[Answer]: A. No — the four criteria listed are complete for pilot

---

## 15. Out of Scope Confirmation

**Context**: The project explicitly excludes external calendar integration for v1.

**Question**: Confirm these are explicitly OUT of scope for v1:

```
A. External calendar integration (Google Calendar, Outlook, CalDAV) — confirmed OUT
B. Recurring meetings — confirmed OUT
C. Mobile app / native clients — confirmed OUT (web/API only)
D. Room equipment booking (projectors, VC units separately) — confirmed OUT
E. Visitor/external guest booking — confirmed OUT
F. Waitlist for fully booked rooms — confirmed OUT
G. Custom — add other explicit out-of-scope items
```

[Answer]: A. External calendar integration (Google Calendar, Outlook, CalDAV) — confirmed OUT

---

## 16. Non-Functional Requirements (NFRs)

**Context**: Team practices require NFR requirements stage later, but some NFRs affect functional design now.

**Question A**: What are the target performance requirements?

```
A. Availability query: p95 < 200ms for 100 rooms
B. Booking creation: p95 < 500ms including overlap check
C. Support 1000 concurrent users
D. 99.9% uptime (excluding planned maintenance)
E. Custom — describe specific targets
```

[Answer]: A. Availability query: p95 < 200ms for 100 rooms

**Question B**: What are the security requirements for v1?

```
A. API authentication required (per DevSecOps S1-S3)
B. Authorization: only booking owner can cancel (per DevSecOps S2)
C. Rate limiting: 10 req/min/user on booking endpoints (per DevSecOps S4)
D. Audit logging on all booking actions (per P4, DevSecOps S5)
E. All of the above (aligned with affirmed DevSecOps rules)
F. Custom — describe
```

[Answer]: A. API authentication required (per DevSecOps S1-S3)

---

## Consolidated Summary Confirmation

**Does this all look correct before I generate the requirements?**

- Looks correct
- Request changes

[Answer]: Looks correct