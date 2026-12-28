# syntax=docker/dockerfile:1.7
ARG FRACTO_BUILD_BASE=node:22-bookworm
ARG FRACTO_RUNTIME_BASE=node:22-bookworm-slim
ARG FRACTO_MODEL_SOURCE=embedded-models
FROM ${FRACTO_BUILD_BASE} AS dependencies
ARG FRACTO_EXPECT_NODE
RUN test -z "$FRACTO_EXPECT_NODE" || test "$(node -p process.versions.node)" = "$FRACTO_EXPECT_NODE"

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential python3 pkg-config git \
    ffmpeg blender python3-numpy \
    libcairo2-dev libpango1.0-dev libjpeg-dev libgif-dev librsvg2-dev \
    && rm -rf /var/lib/apt/lists/*

# Development bind mounts can appear owned by a different UID than the
# container's `node` user. Trust only the known Fracto repositories so Git's
# ownership check remains enabled for every other path.
RUN git config --system --add safe.directory /app \
    && git config --system --add safe.directory /app/servers/fracto-admin-server \
    && git config --system --add safe.directory /app/servers/fracto-ai-server \
    && git config --system --add safe.directory /app/servers/fracto-asset-server \
    && git config --system --add safe.directory /app/servers/fracto-data-server \
    && git config --system --add safe.directory /app/servers/fracto-tiles-server \
    && git config --system --add safe.directory /app/servers/fracto-ui

WORKDIR /app

COPY package.json package-lock.json ./
COPY sdk/package.json sdk/
RUN npm ci

# Service lockfiles use the same local SDK manifest. The complete SDK source
# is copied with the application in the development/build stages.

COPY servers/fracto-admin-server/package.json servers/fracto-admin-server/package-lock.json servers/fracto-admin-server/
RUN npm ci --prefix servers/fracto-admin-server
COPY servers/fracto-ai-server/package.json servers/fracto-ai-server/package-lock.json servers/fracto-ai-server/
RUN npm ci --prefix servers/fracto-ai-server
COPY servers/fracto-asset-server/package.json servers/fracto-asset-server/package-lock.json servers/fracto-asset-server/
RUN npm ci --prefix servers/fracto-asset-server
COPY servers/fracto-data-server/package.json servers/fracto-data-server/package-lock.json servers/fracto-data-server/
RUN npm ci --prefix servers/fracto-data-server
COPY servers/fracto-tiles-server/package.json servers/fracto-tiles-server/package-lock.json servers/fracto-tiles-server/
RUN npm ci --prefix servers/fracto-tiles-server
COPY servers/fracto-ui/package.json servers/fracto-ui/package-lock.json servers/fracto-ui/.npmrc servers/fracto-ui/
RUN npm ci --prefix servers/fracto-ui
# Dependencies are installed as root for reproducible builds. They are read-only
# at runtime, and the final image applies node ownership during COPY; recursively
# chowning every dependency here makes cold builds unnecessarily expensive.

FROM dependencies AS development

ENV NODE_ENV=development \
    FORCE_COLOR=1 \
    FRACTO_UI_MODE=vite \
    FRACTO_WATCH=true \
    FRACTO_TILE_DATA_DIR=/var/lib/fracto/tiles \
    FRACTO_TILE_INDEX_DIR=/var/lib/fracto/index \
    FRACTO_TILE_INDEX_GENERATIONS_TO_KEEP=2 \
    FRACTO_TILE_MIN_FREE_BYTES=1073741824

COPY --chown=node:node . .
RUN node scripts/build_knowledge_bundle.js \
    && chown -R node:node /app/servers/fracto-ai-server/generated
RUN mkdir -p /app/servers/fracto-asset-server/instruments/grandb/samples \
    && chown -R node:node /app/servers/fracto-asset-server/instruments/grandb
RUN mkdir -p /var/lib/fracto/configuration /var/lib/fracto/tiles /var/lib/fracto/index /var/lib/fracto/ai /var/lib/fracto/data-corrections /var/lib/fracto/instruments /app/assets /app/logs /app/videos \
    && chown -R node:node /var/lib/fracto /app/assets /app/logs /app/videos \
    && chmod +x /app/docker-entrypoint.sh

USER node
ENV FRACTO_CONFIGURATION_DIR=/var/lib/fracto/configuration
EXPOSE 3001 3002 3003 3004 3005 3006 3007 3447 3547
ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["node", "--watch", "--max-old-space-size=16384", "index.js"]

FROM dependencies AS ui-build
ARG VITE_FRACTO_PROD_URL=https://fracto.mikehallstudio.com
ENV VITE_FRACTO_PROD_URL=$VITE_FRACTO_PROD_URL
COPY sdk/ sdk/
COPY servers/fracto-ui/ servers/fracto-ui/
# The prebuild reads all services. Run it in the full-source stage below.
RUN npm --prefix servers/fracto-ui --ignore-scripts run build

FROM dependencies AS checked
COPY . .
# Only the deployment helper sets this after matching the checked Git revisions.
ARG FRACTO_PRECHECKED=0
RUN if [ "$FRACTO_PRECHECKED" != 1 ]; then npm run check:push; fi
RUN npm --prefix servers/fracto-ui run prebuild

FROM dependencies AS production-dependencies
RUN npm prune --omit=dev \
    && npm prune --omit=dev --prefix servers/fracto-admin-server \
    && npm prune --omit=dev --prefix servers/fracto-ai-server \
    && npm prune --omit=dev --prefix servers/fracto-asset-server \
    && npm prune --omit=dev --prefix servers/fracto-data-server \
    && npm prune --omit=dev --prefix servers/fracto-tiles-server \
    && npm prune --omit=dev --prefix servers/fracto-ui

# Ordinary Compose builds include models in the main context. The checked
# packager supplies a separate local BuildKit context for incremental transfer.
FROM scratch AS embedded-models
COPY servers/fracto-asset-server/package.json /servers/fracto-asset-server/package.json
FROM ${FRACTO_MODEL_SOURCE} AS production-models

FROM ${FRACTO_RUNTIME_BASE} AS runtime
ARG FRACTO_EXPECT_NODE
RUN test -z "$FRACTO_EXPECT_NODE" || test "$(node -p process.versions.node)" = "$FRACTO_EXPECT_NODE"

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg blender python3-numpy \
    libcairo2 libpango-1.0-0 libjpeg62-turbo libgif7 librsvg2-2 \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    FORCE_COLOR=1 \
    FRACTO_UI_MODE=static \
    FRACTO_INSTRUMENT_DIR=/var/lib/fracto/instruments \
    FRACTO_INSTRUMENT_TRANSFER_PERSISTENT=true \
    FRACTO_TILE_DATA_DIR=/var/lib/fracto/tiles \
    FRACTO_TILE_INDEX_DIR=/var/lib/fracto/index \
    FRACTO_TILE_INDEX_GENERATIONS_TO_KEEP=2 \
    FRACTO_TILE_MIN_FREE_BYTES=1073741824

WORKDIR /app
COPY --from=production-dependencies --chown=node:node /app /app
COPY --from=production-models --chown=node:node / /app/
COPY --chown=node:node . .
COPY --from=ui-build --chown=node:node /app/servers/fracto-ui/dist /app/servers/fracto-ui/dist
COPY --from=checked --chown=node:node /app/servers/fracto-ai-server/generated/knowledge /app/servers/fracto-ai-server/generated/knowledge
RUN mkdir -p /var/lib/fracto/configuration /var/lib/fracto/tiles /var/lib/fracto/index /var/lib/fracto/ai /var/lib/fracto/data-corrections /var/lib/fracto/instruments /app/assets /app/logs /app/videos \
    && chown -R node:node /var/lib/fracto /app/assets /app/logs /app/videos \
    && chmod +x /app/docker-entrypoint.sh

USER node
ENV FRACTO_CONFIGURATION_DIR=/var/lib/fracto/configuration
EXPOSE 3001 3002 3003 3004 3005 3006 3007 3447 3547
VOLUME ["/var/lib/fracto/tiles", "/var/lib/fracto/index", "/var/lib/fracto/ai", "/var/lib/fracto/data-corrections", "/var/lib/fracto/instruments", "/app/assets", "/app/logs", "/app/videos"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=5m --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/readyz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["node", "--max-old-space-size=16384", "index.js"]
