# Build the browser assets (bundles, styles, fonts, service worker) with Bun.
FROM oven/bun:1.5-debian AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

# Runtime: Bun runs the TypeScript server directly; production dependencies and the built assets only.
FROM oven/bun:1.5-debian
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --home /data app && mkdir -p /data && chown app /data
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY tsconfig.json ./
COPY lib ./lib
COPY server ./server
COPY ui ./ui
COPY scripts ./scripts
COPY public ./public
COPY --from=build /app/dist ./dist

ENV NODE_ENV=production DATA_DIR=/data PORT=3000 HOST=0.0.0.0
USER app
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD curl -fsS http://127.0.0.1:3000/health || exit 1
CMD ["bun", "--smol", "server/index.ts"]
