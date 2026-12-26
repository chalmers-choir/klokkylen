# syntax=docker/dockerfile:1
#
# The Klokkylen release images. Build each target from the repository root:
#   docker build -f deploy/Dockerfile --target api .
#       api   bun src/main.ts                       (the Hono API on port 3000; the default command)
#             bun run --cwd apps/api db:migrate     (applies pending migrations and exits)
#   docker build -f deploy/Dockerfile --target web .
#       web   Caddy serving the SPA on port 8080, with the API behind it on the same origin.

ARG BUN_VERSION=1.5.0

FROM oven/bun:${BUN_VERSION} AS deps
WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY shared/package.json shared/
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile

FROM deps AS web-build
COPY tsconfig.base.json tsconfig.json ./
COPY shared shared
COPY VERSION ./
COPY releases releases
COPY apps/web apps/web
RUN bun run --cwd apps/web build

# Bun runs the TypeScript sources directly. drizzle-kit stays in the image so the same image can
# apply its own migrations.
FROM oven/bun:${BUN_VERSION}-slim AS api
WORKDIR /app
# The release's version (the shared release workflow passes it), reported on /api/health.
ARG APP_VERSION=dev
ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    PORT=3000 \
    APP_VERSION=${APP_VERSION}
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=deps /app/shared/node_modules ./shared/node_modules
COPY package.json tsconfig.base.json tsconfig.json ./
COPY shared shared
COPY apps/api apps/api
WORKDIR /app/apps/api
# Bind runtime reporting to this image even if Compose overrides APP_VERSION.
RUN printf '%s\n' "$APP_VERSION" > /app/build-version.txt
USER bun
ENTRYPOINT ["sh", "-ec", "APP_VERSION=$(cat /app/build-version.txt); export APP_VERSION; exec \"$@\"", "release"]
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["bun", "-e", "const r = await fetch('http://127.0.0.1:3000/api/health'); process.exit(r.ok ? 0 : 1)"]
CMD ["bun", "src/main.ts"]

FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /app/apps/web/dist /srv
ARG APP_VERSION=dev
RUN printf '%s\n' "$APP_VERSION" > /srv/build-version.txt
EXPOSE 8080
