# Infrastructure Specification — u4-booking (BookingUnit)

> **Stage**: Infrastructure Design (Construction)
> **Unit**: u4-booking (U4 BookingUnit, `service`)
> **Derived from**: infrastructure-design-questions.md answers (Q1–Q4) + the unit's NFR design artifacts, domain components, functional spec, and contract summary
> **Platform note**: the shared platform decisions were made and answered for u1-auth (docker-compose on a single VM, staging only, self-hosted PostgreSQL container with nightly `pg_dump` backups, self-hosted Prometheus + Loki + Grafana + Alertmanager, no CI platform, plain `.env` secrets). Per Q1, u4-booking inherits them as-is; this document records only what this unit adds to that stack.

---

## Deployment

| Facet | Choice | Rationale |
|-------|--------|-----------|
| Compute model | Inherited — no new container or process. BookingComponent, AvailabilityComponent, and ConfigComponent (plus the unit's middleware chain) ship inside the existing `apps/api` container image deployed by the shared docker-compose stack (Q1) | The unit is a module of the same monolith deployable; Contracts 1, 2, 4 are in-process, SchedulingKernelV1 is a build-time link — no network edge, so no new compute is warranted |
| Networking topology | Inherited — booking routes (`/bookings`, `/rooms/availability`, `/config/*`) are published behind the existing reverse proxy on the VM; `/metrics` and `/health` remain bound to the internal interface only (no public anonymous path, matching u1-auth) | Q1 keeps exposure identical to u1-auth; OBS-u4.2 makes `/health` unauthenticated but internal (liveness + DB deep check) |
| Rate-limit enforcement point | **Deviation from BR4.4's literal "gateway" reading, recorded** (Q2): per-user 10 req/min enforcement runs at the **app edge** in the shared auth middleware chain (which already runs `AuthServiceV1.validateToken` on every request), consuming the `RateLimitConfig` this unit serves; the reverse proxy keeps only a coarse IP/global flood guard | The requirement is per-user, which needs the JWT identity — only the app holds it; a proxy-side JWT parser would add a second validation mechanism the security design ruled out. In this deployment the app edge *is* the last gate before handlers |
| Storage strategy | Inherited — booking/config tables live in the existing PostgreSQL 16 container (`pgdata` volume); **no new volumes** | Q1; state stays in the shared DB (NFR3.1); the in-process TTL cache holds nothing durable |
| Schema objects owned | `bookings` (exclusion constraint on `(room_id, tsrange)` for BR1.3, unique index on `(idempotency_key)` for BR1.5, `status` ∈ {confirmed, cancelled}, immutable `cancellation_reason`), `business_hours_config`, `holidays`, `rate_limit_config` | Owned by this unit per the domain design entity ownership; the exclusion constraint and unique index are schema-level agreements shared with RoomUnit's overlap reading path |
| Environments | Staging only (inherited) | Workshop pilot; production activation follows the team's manual-gate practice when an environment is added |
| IaC approach | Inherited — same versioned `docker-compose.yml` + `.env.example`; the compose app service deploys u4-booking's code once merged. One addition: the **migration step is part of every deploy** (see CI/CD) | Q3: plain SQL migration files checked into the unit, applied explicitly at deploy |
| Resource sizing | Inherited — no separate sizing. The shared app container limit (0.5 vCPU / 256 MB) covers the added modules at pilot scale; this unit's DB share is bounded by **pool max 10, 5 s acquire timeout** (performance design Q5) | 50 concurrent users (NFR1.3) with short transactions (bounded by the 2 s RoomServiceV1 budget) do not saturate a 10-connection pool on the shared instance |
| Multi-replica | Inherited — one app container in v1, same recorded deviation as u1-auth; stateless request handling (config from the TTL cache, no sessions) keeps the scale-up path open | Docker-compose scale-up is manual and untested on this platform; acceptable at workshop staging |

---

## Infrastructure Services

No new services are provisioned. The shared stack below is inherited from the u1-auth specification; rows marked **new** are schema/config objects this unit adds inside inherited services.

| Service | Role | Configuration | Notes |
|---------|------|---------------|-------|
| PostgreSQL 16 (container) | database | Existing shared instance; u4-booking connects with the shared app role, pool max 10 / 5 s acquire timeout | **New objects**: `bookings` table with `EXCLUDE USING gist (room_id WITH =, tsrange(start_time, end_time) WITH &&) WHERE (status = 'confirmed')` (BR1.3 backstop), unique index `(idempotency_key)` (BR1.5), `business_hours_config` + `holidays` + `rate_limit_config` tables. Volume backup (`pgdata`) and nightly `pg_dump` cadence inherited unchanged |
| TTL config cache | cache | In-process, 60 s TTL, explicit invalidation on every admin config write; no negative caching | NOT a deployed service — the config-only cache decision (performance design Q4) deliberately keeps cache infrastructure out of the stack; rooms/bookings are never cached |
| Prometheus (container) | metrics | Existing scrape of `app:3000/metrics` at 15 s; booking counters (`bookings_created_total`, `bookings_cancelled_total`, `booking_requests_failed_total`, `process_uptime_seconds`) ride the same exposition | Q6/OBS-u4.3: in-process registry, Prometheus text format, no push agent; per-instance exposition aggregated by the dashboard |
| Loki + Promtail (containers) | log aggregation | Existing Promtail→Loki ship of app stdout; booking log lines carry the same JSON schema with `service=booking-unit` labels | OBS-u4.1: one structured line per request outcome + domain event lines correlated by request ID and booking ID |
| Grafana (container) | dashboards | Existing datasources; the staging booking dashboard is **specified here, built in the operation phase** (Q4 — same sequencing as u1-auth) | Panel spec in monitoring-design.md |
| Alertmanager (container) | alerting | Inherited, unchanged; **no booking alert rules in v1** | No alerting was requested for the pilot (observability design); metrics are emitted so later rules need no code change |
| Reverse proxy | load-balancer / tls | Inherited TLS termination, security headers, routing; adds a coarse IP/global flood-guard limit only | Per-unit rate limiting is app-edge (Q2); the proxy never sees JWT identity and is not given a JWT-parsing job |
| `/health` endpoint | health check | Shallow process liveness always; deep DB check (`SELECT 1` on the pool); unauthenticated, internal-only, exposes no data | REL-u4.2/OBS-u4.2; serves future restart automation and SLO work |

Explicitly absent: no cache service, no queue, no search, no CDN, no DNS changes, no multi-region — the performance design rules out CDN/HTTP caching (authenticated JSON, nothing cacheable) and queues (all-or-nothing booking + same-transaction audit, BR4.1); all collaborators are in-process.

---

## Shared Infrastructure

| Shared Resource | Owner Unit | Consumer Units | Access Boundary |
|-----------------|-----------|----------------|-----------------|
| PostgreSQL instance (staging VM) | BookingUnit (schema owner for booking/config tables) | AuthUnit (users, refresh tokens), RoomUnit (rooms, room bookings read path), AuditUnit (audit log) | Separate schemas per unit; this unit's pool (max 10) bounds its connection share; the exclusion constraint and `(idempotency_key)` unique index are schema-level agreements RoomUnit's booking-read path relies on |
| Rate-limit configuration | BookingUnit (stores and serves via `GET /config/rate-limit`; admin writes via `PUT /config/rate-limit`) | App-edge auth middleware (consumer/enforcer), admins (writers) | Enforcement is the middleware's; this unit never enforces and never emits `X-RateLimit-*` headers — gateway-side 429 accounting stays with the enforcer (no double counting) |
| Reverse proxy / gateway | BookingUnit (public API owner per Contract 7) | AuthUnit (auth routes), all units | Booking routes mounted under the shared ingress; this unit owns its route handlers only |
| Prometheus / Loki / Grafana stack | Operations (platform) | All units | Each unit emits its own metrics/logs; dashboards are shared views, data label-partitioned by `service` (booking panels filter on `service=booking-unit`) |

---

## Deployment Topology (text)

```
[ VM: staging ]  (inherited stack — no new boxes)
  +-- reverse proxy (TLS, headers, coarse IP flood guard) -- :443 public
  |     +-- apps/api container :3000
  |           |- u1-auth modules   (existing)
  |           |- u2-room modules   (existing)
  |           |- u4-booking modules: booking/availability/config routes,
  |           |   auth middleware (token validation + per-user rate limit),
  |           |   TTL config cache, /metrics, /health
  |           +-- pg container :5432 (volume pgdata)
  |                 |- bookings (exclusion constraint, idempotency unique index)
  |                 |- business_hours_config, holidays, rate_limit_config
  |- prometheus :9090 -- scrapes app:3000/metrics (booking counters included)
  |- alertmanager :9093 (no booking rules in v1)
  |- loki :3100 <- promtail (docker logs; booking lines label-partitioned)
  +-- grafana :3001 (internal; booking dashboard built in operation phase)
```

<!-- Text fallback: The staging VM runs the same compose stack as before. The single apps/api container now also serves the booking, availability, and config routes with their middleware, cache, metrics and health endpoints; the shared PostgreSQL container gains the booking and config tables; monitoring, logging and dashboards are the existing self-hosted stack, extended with booking panels in the operation phase. Nothing else changes. -->

---

## Traceability (summary — full mapping in traceability.json)

| NFR design decision | Infrastructure answer |
|---------------------|----------------------|
| Config-only TTL cache (performance design Q4) | No cache service — in-process 60 s TTL cache; NFR1.1 hot path keeps config reads off the DB |
| Parallel fan-out inside a 2 s budget (Q3) | No infrastructure — in-process orchestration over the shared DB; nothing to provision |
| Pool max 10 / 5 s acquire (Q5) | Connection share on the inherited PostgreSQL container; protects the shared instance |
| Stateless scaling (scalability design) | No replica infrastructure in v1; recorded deviation inherited from u1-auth |
| Delegate token validation (security design Q1) | No JWT material provisioned for this unit — validation is in-process via AuthServiceV1 |
| App-edge per-user rate limiting (Q2) | Middleware in the existing app container; proxy keeps a coarse flood guard; deviation from BR4.4's literal reading recorded |
| Audit in same transaction (BR4.1) | No queue/messaging infrastructure — deliberate fail-closed design |
| `/health` liveness + deep DB check (REL-u4.2, OBS-u4.2) | Unauthenticated internal probe endpoint on the existing container |
| `/metrics` counters (OBS-u4.3) | Existing Prometheus scrape; no new collection infrastructure |
| Structured logs (OBS-u4.1) | Existing Promtail→Loki ship; booking lines label-partitioned |
| Dashboard (OBS-u4.3, Q4) | Specified in monitoring-design.md; built in the operation phase |
| Booking history retained indefinitely (NFR4.1) | Existing `pgdata` volume + inherited backup cadence; row counts charted as the growth signal |

---

## Upstream Sources

This specification consumes: `performance-design` (TTL cache, pool sizing, fan-out budget — none of which need provisioned infrastructure), `security-design` (secrets delivery, delegated validation, rate-limit placement), `scalability-design` (stateless handling, shared-DB bottleneck bounds), `reliability-design` (fail-closed semantics, health endpoint, durability in PostgreSQL), `observability-design` (metric catalogue, log schema, dashboard scope), `logical-components` (single-process component inventory, failure domains, shared resources), `components` (entity ownership, shared PostgreSQL dependency), `functional-spec` (endpoints mounted, workflows served, error semantics), and `contract-summary` (in-process Contracts 1/2/4, build-time Contract 3, public Contract 7 endpoints).

## Open Questions

- **OQ-ID4**: When production is added, revisit the shared-instance connection budget (pool 10 vs other units) and the multi-replica path together — same review as u1-auth's OQ-ID1/OQ-ID2.
