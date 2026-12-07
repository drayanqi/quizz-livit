# Stage 1 — build the React SPA (Vite bundle + type check).
FROM node:26-slim AS web-build
WORKDIR /app
COPY package.json package-lock.json ./
# Prebuilds for better-sqlite3 and the esbuild/rollup platform binaries ship
# in their packages; the implicit node-gyp rebuild would need python/make/g++.
RUN npm ci --ignore-scripts
COPY tsconfig.json vite.config.ts index.html ./
COPY src/ ./src/
# The avatar SVGs (E02) live in public/ — Vite copies it into dist/web.
COPY public/ ./public/
RUN npm run build

# Stage 2 — one slim Node process serving the Fastify API and the built SPA.
# The server runs from TypeScript via Node's native type stripping (Node 26).
FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data

# /data is the named-volume mount point (deploy/docker-compose.yml); owned by
# the `node` user so the named volume initializes writable.
RUN mkdir -p /data && chown node:node /data

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY src/server/ ./src/server/
COPY src/shared/ ./src/shared/
COPY --from=web-build /app/dist/web ./dist/web

EXPOSE 3000
USER node
CMD ["node", "src/server/index.ts"]
