# Infrastructure Specification — u2-room (RoomUnit)

> **Unit**: u2-room (RoomUnit, `service`) — Room catalog management
> **Consumes**: `performance-design`, `security-design`, `scalability-design`, `reliability-design`, `observability-design`, `logical-components` (all under nfr-design/), `components`, `functional-spec`, `contract-summary`, `infrastructure-design-questions.md` (Q1: A — inherit as-is; Q2: A — Alertmanager to shared team channel)
> **Decision basis (Q1 answer A)**: u2-room inherits the u1-auth platform decisions as-is — docker-compose on a single VM, staging only, self-hosted PostgreSQL container, self-hosted Prometheus + Loki, no CI platform (local builds), plain `.env` secrets, no cross-region DR. No unit-specific infrastructure exists: u2-room adds code inside the existing `apps/api` deployable, its table in the existing database, and labels/counters on the existing observability stack.

---

## Deployment

| Facet | Choice | Rationale |
|-------|--------|-----------|
| Compute model | Docker containers via docker-compose on a single VM (inherited) | Workshop-minimal; u2-room is a module inside the single `apps/api` container — no new container, image, or service |
| Unit-specific compute | None — room endpoints and `RoomServiceV1` live in the existing `apps/api` container | Q1 answer A: no unit-specific infrastructure |
| Networking topology | Existing compose network; ingress through the existing app port | Room endpoints are routes on the existing HTTP surface; no new listener or proxy rule |
| Storage strategy | Room table in the existing self-hosted PostgreSQL container with volume backups (inherited) | Same database instance and backup posture as the rest of the shared schema; standard volume backups cover room rows (NFR3.4.1) |
| Environments | Staging only (inherited; pilot workshop, no production yet) | Matches u1-auth's Q2 decision and the pilot scope; production environment deferred |
| IaC approach | docker-compose files versioned in the code repo (inherited) | Room module needs no compose change beyond what the monolith already declares; no new stack |
| Resource sizing | Inherited container sizes; no room-specific sizing | Room workload is a fraction of the monolith's existing profile (NFR1.5: ≤10 rooms, rare writes) |

## Infrastructure Services

| Service | Role | Configuration | Notes |
|---------|------|---------------|-------|
| PostgreSQL (self-hosted container, existing) | database | Shared instance, volume backups (inherited) | Room rows live here; BR2.3 partial unique index on active names and the shared `bookings` index on `room_id` + time range are schema-level, owned by their units' migration work — no new database service for u2-room |
| Prometheus + Loki (self-hosted, existing) | metrics + logs platform | Room route labels on the shared request-metrics middleware; deactivation-conflict counter exposed on the existing `/metrics` endpoint | Q3 (NFR Design): no second instrumentation pipeline; scraping jobs unchanged — room metrics ride the app's existing scrape target |
| Alertmanager (existing) | alert routing | Room alert rules route to the shared team channel (chat webhook) — same destination as u1-auth's alerts | Q2 answer A |
| Load balancer / DNS / CDN / queue / cache | not applicable | — | Single VM staging; room reads need no cache (NFR1.5.2) and no queue exists in the design |

## Shared Infrastructure

| Shared Resource | Owner Unit | Consumer Units | Access Boundary |
|-----------------|-----------|----------------|-----------------|
| `rooms` table (PostgreSQL) | u2-room | u4-booking (via `RoomServiceV1.getRooms()`) | In-process interface only; no other unit writes room rows |
| `bookings` table (PostgreSQL) | u4-booking | u2-room (BR2.4 precondition read; `getBookings`) | u2-room has read-only access; relies on the FR3.5 index; never writes booking rows |
| Shared database container + backups | project (u1-auth's infra decision) | all units | Same instance; parameterized queries only |
| Shared metrics middleware + `/metrics` | project (monolith) | u2-room (room route label, conflict counter), other units | Middleware owned at project level; u2-room adds labels, not new endpoints |
| Prometheus / Loki / Alertmanager | project (u1-auth's infra decision) | u2-room observability | Same scrape targets, log pipeline, and alert destination |
| `AuthServiceV1.validateToken` | u1-auth | u2-room (all room endpoints) | In-process call; auth failure throws → 401/403 (Q2 NFR-Design decision) |

## Environment parity note

Staging is the only environment in v1; when a production environment is added later, it uses the same compose topology at production scale (parity rule) — the room module needs no environment-specific configuration beyond the existing `.env` secrets (JWT, `DATABASE_URL`).
