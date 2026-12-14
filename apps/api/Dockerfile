# Multi-stage build for the AuthUnit service (@mrbooking/api workspace package).
# (infrastructure-specification: node:20-slim, non-root user, healthcheck on /health/live).
# Build context: apps/api/ — the npm-workspaces lockfile lives at the repo root,
# outside this context, so the build installs from the workspace package manifest.

# --- Build stage: compile TypeScript with the full dev toolchain ---
FROM node:20-slim AS build
WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY tsconfig.json tsconfig.typecheck.json ./
COPY src ./src
COPY migrations ./migrations
RUN npm run build

# Prune to production dependencies for the runtime image.
RUN npm prune --omit=dev

# --- Runtime stage: minimal image, non-root, healthchecked ---
FROM node:20-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./package.json

USER node

EXPOSE 3000

# Container-level probe on the liveness endpoint (RD1.4). The compose stack
# additionally wires /health/ready for orchestration.
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/src/main.js"]
