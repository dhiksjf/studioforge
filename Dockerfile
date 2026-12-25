# StudioForge - single-container deployment for Koyeb's free instance
# (512 MB RAM, 2 GB ephemeral disk, no volumes): the Next.js server and a local
# PostgreSQL cluster run together in this image. The database is initialized on
# boot and the schema is applied from db/schema.sql.

########## build ##########
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Module-scope guard in src/db/index.ts needs a value at build time; never connected during build.
ENV DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/app_db
RUN npm run build

########## runtime ##########
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    NODE_OPTIONS=--max-old-space-size=320
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql postgresql-client ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /var/lib/postgresql/*/main /etc/postgresql
WORKDIR /app
COPY --from=build /app/package.json /app/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/next.config.ts ./
COPY db/schema.sql ./db/schema.sql
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
ENV PORT=3000 HOSTNAME=0.0.0.0
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
