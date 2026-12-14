# Personas — Meeting Room Booking System

> **Source**: User Stories Plan (confirmed) + Requirements Analysis
> **Traceability**: See `traceability.json` for requirement coverage

---

## Persona 1: Employee (Booker)

**Role**: Any employee needing a meeting room

**Primary Goals**:
- Find an available room quickly for a meeting
- Book the room with minimal friction (room, date, time, duration)
- Cancel a booking when plans change
- View their own upcoming bookings

**Pain Points**:
- Double-bookings via chat/email coordination
- No visibility into which rooms are free at a given time
- Manual back-and-forth to confirm schedules
- No self-service cancellation — must ask organizer or admin

**Typical Workflows**:
1. **Quick booking**: Check availability for "now + 30 min", book immediately
2. **Planned booking**: Check availability for specific date/time next week, book
3. **Reschedule**: Cancel existing booking, book new time
4. **View my bookings**: See upcoming meetings to avoid conflicts

**Permissions**:
- Create bookings for themselves
- View/cancel their own bookings
- View room catalog and availability
- Cannot manage room catalog
- Cannot view other users' bookings
- Cannot access audit log

**Constraints**:
- Rate limited: 10 requests/minute on booking endpoints
- Must authenticate via JWT/session
- Bookings must respect business hours (Mon-Fri 08:00–18:00, configurable TZ)
- No recurring meetings in v1

---

## Persona 2: Admin (Room Manager)

**Role**: Facilities/IT admin managing room catalog and auditing usage

**Primary Goals**:
- Maintain room catalog (add/update/deactivate rooms)
- Review booking history and audit trail
- Override cancellations when needed
- Monitor room utilization

**Pain Points**:
- No audit trail of who booked what and when
- Manual room management (spreadsheets, physical calendars)
- No visibility into room utilization or conflicts
- Cannot override stuck/cancelled bookings

**Typical Workflows**:
1. **Room setup**: Add new room with ID, name, capacity, location
2. **Room maintenance**: Update room details, deactivate rooms under renovation
3. **Audit review**: View all booking create/cancel events with user, room, time
4. **Override cancellation**: Cancel any booking (e.g., no-show, emergency)
5. **Utilization review**: (Future) See booking density per room/time

**Permissions**:
- All Employee permissions
- Full room CRUD (create, read, update, deactivate)
- View all bookings (any user)
- Cancel any booking (override)
- Access audit log
- Configure business hours (global setting)

**Constraints**:
- Authenticated via JWT with `role=admin` claim
- Rate limited: 10 requests/minute on booking endpoints (same as employee)
- Audit log access restricted to admin role

---

## Persona Relationships & Priority

| Priority | Persona | Rationale |
|----------|---------|-----------|
| 1 | **Employee (Booker)** | Primary user; pilot success criteria all map to Employee workflows |
| 2 | **Admin (Room Manager)** | Enables Employee workflows (room catalog) and compliance (audit); smaller user base |

---

## Persona Traceability

| Persona | Covers Requirements |
|---------|---------------------|
| Employee | FR1.1–FR1.4, FR3.1–FR3.8, FR4.1–FR4.4, FR5.1–FR5.3, NFR1.1–NFR1.3, NFR2.1–NFR2.5 |
| Admin | FR2.1–FR2.4, FR5.4, FR6.1–FR6.3, NFR2.2, NFR2.4 |