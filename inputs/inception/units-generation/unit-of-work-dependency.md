# Unit Dependency DAG — Meeting Room Booking System

> **Source**: Unit-of-work.md + Domain Design component dependencies
> **Scope**: Topology only — no economic sequencing (that is Delivery Planning's job)

---

## Dependency Graph (Prose)

### U1: AuthUnit (`u1-auth`)
- **Depends on**: none (foundational)
- **Dependents**: U2 RoomUnit, U4 BookingUnit, U5 AuditUnit
- **Integration**: Sync in-process calls: `AuthComponent.validateToken(token)` → returns `{ user_id, role }`

### U2: RoomUnit (`u2-room`)
- **Depends on**: U1 AuthUnit (admin token validation for writes)
- **Dependents**: U4 BookingUnit (room details, existing bookings)
- **Integration**: Sync in-process calls:
  - `RoomComponent.getRooms()` → `Room[]` (for availability enrichment)
  - `RoomComponent.getBookings(roomId, start, end)` → `Booking[]` (for overlap check)

### U3: SchedulingUnit (`u3-scheduling`) — **Library**
- **Depends on**: none at runtime (pure functions)
- **Build-time dependency**: Consumed by U4 BookingUnit at compile time
- **Called by**: U4 BookingUnit (AvailabilityComponent + BookingComponent)
- **Integration**: Direct function calls (no network, no async):
  - `checkOverlap(roomId, start, end)`
  - `computeAvailability(roomIds, start, end)`
  - `validateBusinessHours(start, end)`

### U4: BookingUnit (`u4-booking`) — **Walking Skeleton**
- **Depends on**:
  - U1 AuthUnit (token validation on all endpoints)
  - U2 RoomUnit (room details, existing bookings for overlap check)
  - U3 SchedulingUnit (build-time: overlap, availability, business hours)
  - U5 AuditUnit (audit logging in same transaction)
  - *Self*: ConfigComponent (internal, no cross-unit dep)
- **Dependents**: U5 AuditUnit (receives audit events)
- **Integration**:
  - Sync calls to U1, U2, U5
  - Build-time link to U3
  - **Walking Skeleton**: For skeleton demo, U2 RoomUnit calls are **mocked** (in-memory room data). Full U2 integration in later increment.

### U5: AuditUnit (`u5-audit`)
- **Depends on**: U1 AuthUnit (admin token validation for audit queries)
- **Dependents**: U4 BookingUnit (calls `AuditComponent.logEvent()`)
- **Integration**: Sync in-process call from U4: `AuditComponent.logEvent(event)` within same DB transaction
- **Event Types**: Defined in U5 (public API); U4 imports and uses them

---

## Parallel Development Opportunities

Units with **no dependency between them** can be developed in parallel (each in its own copy of the repo with only its dependencies present):

| Parallel Set | Units | Reason |
|--------------|-------|--------|
| **Set 1** | U1 AuthUnit, U3 SchedulingUnit | No dependencies; can start immediately |
| **Set 2** | After U1 done → U2 RoomUnit | Depends only on U1 |
| **Set 3** | After U1+U5 done → U4 BookingUnit | Depends on U1, U2, U3, U5 |
| **Set 4** | After U1 done → U5 AuditUnit | Depends only on U1 |

**No cycles** — DAG is acyclic. U5 defines AuditEvent types; U4 imports them and calls `logEvent()`.

---

## ⚠️ Cycle Resolved: U5 Defines Event Types

**Original concern**: U4 calls U5 (audit logging) **and** U5 receives events from U4.

**Resolution**: **U5 defines `AuditEvent` types as its public API**. U4 imports these types and calls `U5.logEvent(event)`. U5 has **no dependency on U4** — it only depends on U1 (for admin auth on queries).

- **Build time**: Acyclic (U5 → types; U4 → U5)
- **Runtime**: U4 calls U5 within same transaction (monolith, in-process)
- **Not a topological blocker**: U5 compiles without U4; U4 compiles with U5's interface

---

## Integration Points Summary

| From → To | Mechanism | Contract | Notes |
|-----------|-----------|----------|-------|
| U4 → U1 | Sync call | `validateToken(token): {user_id, role} \| Error` | Every protected endpoint |
| U4 → U2 | Sync call | `getRooms(): Room[]`, `getBookings(roomId, start, end): Booking[]` | Availability + overlap check |
| U4 → U3 | Build-time link | Pure functions (see U3 deliverables) | No runtime call |
| U4 → U5 | Sync call (same TX) | `logEvent(event): void` — `AuditEvent` types defined in U5 | Audit in booking transaction |
| U2 → U1 | Sync call | `validateToken(token)` | Admin writes only |
| U5 → U1 | Sync call | `validateToken(token)` | Admin audit queries only |

---

## Walking Skeleton — First Integrated Slice

**Unit**: U4 BookingUnit (with mocks for U2 RoomUnit)

**Exercises end-to-end**:
1. `GET /rooms/availability` → returns mocked room availability (uses U3 SchedulingUnit for calculation)
2. `POST /bookings` → creates booking (uses U3 for overlap check, U5 for audit, U1 for auth)
3. `DELETE /bookings/{id}` → cancels booking (frees slot, audit logged)

**Mocks for skeleton**:
- Room data: in-memory array in BookingUnit (replaces U2 calls)
- Room details in availability: hardcoded in BookingUnit

**Real integration in later units**:
- U2 RoomUnit replaces mocks (U4 calls real U2)
- U1 AuthUnit provides real tokens
- U5 AuditUnit provides real audit persistence

---

## Fenced YAML Edge Block (Machine-Readable)

```yaml
units:
  - name: u1-auth
    kind: service
    depends_on: []
  - name: u2-room
    kind: service
    depends_on: [u1-auth]
  - name: u3-scheduling
    kind: library
    depends_on: []
  - name: u4-booking
    kind: service
    depends_on: [u1-auth, u2-room, u3-scheduling, u5-audit]
  - name: u5-audit
    kind: service
    depends_on: [u1-auth]
```

**Notes on edge block**:
- U4 depends on U5 for audit logging interface (compile-time)
- U5 depends on U4 for event types (compile-time) — **compile-time cycle, resolved by interface segregation**
- U3 (library) has no runtime deps; U4 links it at build time
- All unit names are lowercase path-segment identifiers
- Graph is acyclic at **build time** if U5 depends only on U4's event *types* (not implementation)