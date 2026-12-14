# Code Summary — u2-room (RoomUnit)

> **Stage**: Code Generation (Construction) · **Unit**: u2-room (RoomUnit, `service`)
> **Testing Contract**: test-after (implement → test per layer), strategy Minimal, workshop scope
> **Location**: `repos/meeting-room-booking-app/apps/api` (npm-workspaces monorepo; team practice: build service Units directly at the monorepo paths)

## What was built

The RoomUnit inside the existing `apps/api` Fastify service: the Room entity and data model, the `RoomServiceV1` contract (Contract 2), the room repository/service, five room HTTP routes with per-request auth and validation, room observability wiring, migration `004_create_rooms`, and their tests.

## Files created (application source)

| Path (under `repos/meeting-room-booking-app/apps/api/`) | Purpose |
|---|---|
| `src/domain/entities/Room.ts` | Room entity + BR2.7 field-limit constants (entities.md) |
| `src/domain/contracts/RoomServiceV1.ts` | Contract 2 interface (`getRooms`, `getBookings`, Room/Booking shapes), exported for u4-booking |
| `src/domain/repositories/RoomRepository.ts` | Repository interface + row mappers (rooms table, shared bookings read, Q6) |
| `src/adapters/db/repositories/PgRoomRepository.ts` | PostgreSQL implementation; parameterized queries only (NFR2.11.1); `transaction()` for single-transaction writes (NFR3.3) |
| `src/domain/errors/RoomErrors.ts` | Domain error taxonomy: validation (400), name conflict (409), deactivation blocked (409 + blocking list), not found (404) |
| `src/domain/services/RoomService.ts` | Business logic: create/update/deactivate (BR2.3–BR2.8), `getRooms()`/`getBookings()` (Contract 2, BR2.9); injectable clock for BR2.4 |
| `src/adapters/http/schemas/rooms.ts` | Zod boundary schemas (BR2.7 limits) + pagination parsing (`page` ≥ 1 fallback, `pageSize` clamp 100 — NFR2.11.2) |
| `src/adapters/http/routes/rooms.ts` | The five room routes; auth via `AuthServiceV1.validateToken` in-process (Q2), admin role check → 403 "Admin access required" (BR2.1/BR2.2); NFR-OBS-3 counter increments and `room_id` request logs |
| `migrations/004_create_rooms.ts` | `rooms` table + partial unique index `lower(btrim(name)) WHERE status = 'active'` (BR2.3, Q1) |
| `tests/fixtures/rooms.ts` | Room/booking fixtures (active/deactivated, blocking/ended bookings) |
| `tests/unit/helpers/fakeRoomRepository.ts` | In-memory `RoomRepository` fake shared by unit tests |
| `tests/unit/domain/roomService.test.ts` | 10 service unit tests (BR2.3/2.4/2.6/2.7/2.8, Contract 2 reads) |
| `tests/unit/api/roomsApi.test.ts` | 10 Fastify `inject` endpoint tests (US2.1–US2.5 ACs) |
| `tests/integration/roomsDataModel.test.ts` | 4 data-model tests against Testcontainers PostgreSQL 16 (BR2.3 index semantics) |
| `tests/integration/roomsRepository.test.ts` | 4 repository tests against Testcontainers PostgreSQL 16 (BR2.4/BR2.9, pagination) |

## Files modified (existing shared wiring)

| Path | Change |
|---|---|
| `migrations/index.ts` | Registered migration 004 in the ordered migration list |
| `src/app.ts` | `AppDependencies` gained `roomService`, `roomRepository`, `roomMetrics`; room per-request metrics hook and room route registration wired |
| `src/main.ts` | Composition root builds `PgRoomRepository` + `RoomService` and `RoomMetrics` (shared registry) |
| `src/adapters/http/routes/index.ts` | `RouteDependencies` extended; `registerRoomRoutes` called |
| `src/adapters/http/errorHandler.ts` | Maps the room domain errors to RFC 7807 ProblemDetails (400 with `errors`, 409 with duplicate name / `blockingBookings` extension, 404); Zod 400 detail now lists validation issues (AC2.3.2) |
| `src/adapters/observability/metricsHooks.ts` | `RoomMetrics` (`room_deactivation_conflicts_total{cause}`, room request-rate counter + latency histogram with room route label — NFR-OBS-1/2/3/4, Q3) and `registerRoomRouteMetrics` |
| `tests/integration/helpers/db.ts` | `truncateAll` includes `rooms` (test isolation for the new table) |
| `tests/unit/api/authApi.test.ts` | `buildApp` call updated for the extended `AppDependencies` |

No new dependencies; no new configuration files; no root-level config (team practice). `package.json` untouched.

## Design notes

- **BR2.3 uniqueness** is enforced twice by design: the app-level normalized check inside the write transaction (NFR3.3) and the partial unique index as the race loser's backstop → HTTP 409.
- **BR2.4** uses an injected clock; any booking with `end_time > now` blocks (in-progress bookings block, Q3). The shared `bookings` table does not exist until u4-booking ships; repository read paths are written against the agreed shape and integration tests create a test-only `bookings` table with those columns (Q6).
- **Deactivate-via-PUT** shares the BR2.4 precondition with `DELETE` (WF2.4 step 6); any transition into `active` re-runs the name check (BR2.6/BR2.3).
- **Observability**: the shared per-request metrics middleware did not exist after u1-auth (u1 ships domain-hook metrics only), so the room route-label pipeline was implemented in `metricsHooks.ts` as the plan directs — no second instrumentation pipeline.

## Test results (commands from unit-test-instructions.md, run from the workspace root)

| Command | Result |
|---|---|
| `npm --prefix repos/meeting-room-booking-app/apps/api run test:unit` | 5 files, **39 tests passed** |
| `npm --prefix repos/meeting-room-booking-app/apps/api run test:integration` | 4 files, **16 tests passed** |
| `npm --prefix repos/meeting-room-booking-app/apps/api run typecheck` | pass |
| `npm --prefix repos/meeting-room-booking-app/apps/api run build` | pass |
| `npx eslint src migrations tests` (apps/api) | pass (pre-existing `dist/` lint noise excluded) |

Baseline before this unit's changes: unit 19/19 green, integration 8/8 green (unchanged tree, Step 2).
