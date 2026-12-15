# Multi-stage build for the @mrbooking/api service (AuthUnit + booking/room modules).
# (infrastructure-specification: node:20-slim, non-root user, healthcheck on /health/live).
# Build context: the repository ROOT — the npm-workspaces lockfile and the
# @mrbooking/scheduling workspace package live there, so the build resolves
# dependencies with `npm ci`, compiles scheduling first and then the API,
# and prunes to production dependencies for the runtime image.

# --- Build stage: compile TypeScript with the full dev toolchain ---
FROM node:20-slim AS build
WORKDIR /app

# Manifests only first: the dependency install stays cached while sources change.
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/scheduling/package.json packages/scheduling/package.json
COPY apps/api/package.json apps/api/package.json
RUN npm ci --no-audit --no-fund

# Sources + TypeScript build configuration.
COPY packages/scheduling/tsconfig.json packages/scheduling/tsconfig.json
COPY packages/scheduling/src packages/scheduling/src
COPY apps/api/tsconfig.json apps/api/tsconfig.json
COPY apps/api/src apps/api/src
COPY apps/api/migrations apps/api/migrations

# scheduling compiles first: @mrbooking/api resolves its types and runtime
# output from packages/scheduling/dist (build-time link, Contract 3).
RUN npm run build -w @mrbooking/scheduling \
 && npm run build -w @mrbooking/api \
 && npm prune --omit=dev

# --- Runtime stage: minimal image, non-root, healthchecked ---
FROM node:20-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production

# node_modules keeps the @mrbooking/scheduling symlink -> ../packages/scheduling,
# so the link target (manifest + compiled dist) is reproduced at the same path.
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages/scheduling/package.json ./packages/scheduling/package.json
COPY --from=build --chown=node:node /app/packages/scheduling/dist ./packages/scheduling/dist
# The "type": "module" field of apps/api must govern ./dist — copied as /app/package.json.
COPY --from=build --chown=node:node /app/apps/api/package.json ./package.json
COPY --from=build --chown=node:node /app/apps/api/dist ./dist

USER node

EXPOSE 3000

# Container-level probe on the liveness endpoint (RD1.4). The compose stack
# additionally wires /health/ready for orchestration.
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/src/main.js"]
