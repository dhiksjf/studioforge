#!/bin/bash
# Boots a local PostgreSQL cluster (ephemeral disk), applies the schema on an
# empty database, then hands the container over to the Next.js server.
set -euo pipefail

PGDATA="${PGDATA:-/var/lib/postgresql/data}"
PGBIN="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -n 1)"
DB_NAME="${DB_NAME:-app_db}"

pg() { su postgres -s /bin/bash -c "$*"; }

# 1. First boot: initialize the cluster with small-memory settings.
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  mkdir -p "$PGDATA" /var/run/postgresql
  chown -R postgres:postgres "$PGDATA" /var/run/postgresql
  pg "'$PGBIN/initdb' -D '$PGDATA' -U postgres --auth=trust --encoding=UTF8 --locale=C.UTF-8" >/tmp/initdb.log 2>&1
  cat >> "$PGDATA/postgresql.conf" <<EOF
listen_addresses = '127.0.0.1'
port = 5432
unix_socket_directories = '/var/run/postgresql'
shared_buffers = 32MB
max_connections = 30
work_mem = 2MB
maintenance_work_mem = 32MB
fsync = off
synchronous_commit = off
full_page_writes = off
EOF
fi

# 2. Start PostgreSQL and wait until it accepts connections.
pg "'$PGBIN/pg_ctl' -D '$PGDATA' -l /tmp/postgres.log -w start" || { cat /tmp/postgres.log; exit 1; }

# 3. Create the application database when missing.
if [ "$(pg "psql -h 127.0.0.1 -U postgres -tAc \"SELECT 1 FROM pg_database WHERE datname='$DB_NAME'\"" | tr -d '[:space:]')" != "1" ]; then
  pg "createdb -h 127.0.0.1 -U postgres '$DB_NAME'"
fi

# 4. Apply the schema when the database is empty.
if [ "$(pg "psql -h 127.0.0.1 -U postgres -d '$DB_NAME' -tAc \"SELECT to_regclass('public.devices')\"" | tr -d '[:space:]')" != "devices" ]; then
  pg "psql -h 127.0.0.1 -U postgres -d '$DB_NAME' -v ON_ERROR_STOP=1 -f /app/db/schema.sql"
fi

# 5. Start the Next.js server in the foreground (bound on all interfaces for Koyeb's proxy).
exec node node_modules/next/dist/bin/next start -H 0.0.0.0 -p "${PORT:-3000}"
