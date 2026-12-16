# syntax=docker/dockerfile:1.7
# One Dockerfile, four images:
#   docker build -f infra/docker/Dockerfile --target api     -t devmemory-api .
#   docker build -f infra/docker/Dockerfile --target worker  -t devmemory-worker .
#   docker build -f infra/docker/Dockerfile --target migrate -t devmemory-migrate .
#   docker build -f infra/docker/Dockerfile --target web     -t devmemory-web .
# The TypeScript services run through tsx (the same code path the tests exercise).

ARG NODE_IMAGE=node:22-bookworm-slim

# ── dependencies (cached until a package.json or the lockfile changes) ──
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/irys-adapter/package.json packages/irys-adapter/
COPY packages/shared/package.json packages/shared/
RUN npm ci --no-audit --no-fund

# ── server source (API, worker, migrations) ──
FROM deps AS server-src
COPY tsconfig.base.json tsconfig.json ./
COPY packages packages
COPY apps/api apps/api
COPY apps/worker apps/worker

FROM ${NODE_IMAGE} AS server
ENV NODE_ENV=production
WORKDIR /app
COPY --from=server-src --chown=node:node /app /app
USER node

FROM server AS api
ENV PORT=8080
EXPOSE 8080
CMD ["node", "--import", "tsx", "apps/api/src/index.ts"]

FROM server AS migrate
CMD ["node", "--import", "tsx", "packages/db/src/migrate.ts"]

FROM server AS worker
# Blackboard MCP state lives here: mount a persistent disk (it must survive restarts).
ENV IRYS_BLACKBOARD_DIR=/app/data/irys
USER root
RUN mkdir -p /app/data/irys && chown -R node:node /app/data
USER node
VOLUME ["/app/data"]
CMD ["node", "--import", "tsx", "apps/worker/src/index.ts"]

# ── dashboard ──
FROM deps AS web-build
ENV NEXT_TELEMETRY_DISABLED=1
# Only used by the /api rewrite when the dashboard is NOT behind the shared load balancer.
ARG API_INTERNAL_URL=http://localhost:4000
ENV API_INTERNAL_URL=${API_INTERNAL_URL}
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm run build -w @devmemory/web

FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080
WORKDIR /app
COPY --from=web-build --chown=node:node /app /app
USER node
EXPOSE 8080
CMD ["sh", "-c", "exec node node_modules/next/dist/bin/next start apps/web -p ${PORT}"]
