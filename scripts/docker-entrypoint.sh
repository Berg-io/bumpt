#!/bin/sh
set -e

echo "=== bum.pt - Starting ==="

# Community policy: local license key installation is disabled.
# The edition comes from src/pro/EDITION ("pro", or "community" in the Community
# repository, where src/pro is replaced by community-stubs/src/pro).
EDITION="$(tr -d '[:space:]' < /app/src/pro/EDITION 2>/dev/null || echo pro)"
DEFAULT_DISABLE_LICENSE_INSTALL=false
if [ "$EDITION" = "community" ]; then
  DEFAULT_DISABLE_LICENSE_INSTALL=true
fi
if [ "${BUMPT_DISABLE_LICENSE_INSTALL:-$DEFAULT_DISABLE_LICENSE_INSTALL}" = "true" ]; then
  unset LICENSE_KEY
  echo "Community mode: local license activation is disabled."
fi

# ── Validate required secrets in production ──
if [ "$NODE_ENV" = "production" ]; then
  INSECURE=""
  STRICT_ENV_VALIDATION="${STRICT_ENV_VALIDATION:-false}"
  if [ -z "$JWT_SECRET" ] || [ "$JWT_SECRET" = "change-this-to-a-secure-random-string-in-production" ] || [ "$JWT_SECRET" = "please-change-this-secret-in-production" ] || [ "$JWT_SECRET" = "fallback-dev-secret" ]; then
    # A publicly known JWT secret lets anyone forge an admin session.
    # Generate a random one once and keep it in the data volume so sessions survive restarts.
    JWT_SECRET_FILE="/app/data/.jwt_secret"
    if [ ! -s "$JWT_SECRET_FILE" ]; then
      (umask 077 && node -e "process.stdout.write(require('crypto').randomBytes(48).toString('hex'))" > "$JWT_SECRET_FILE")
      echo "JWT_SECRET was missing or a default value: generated a random one in $JWT_SECRET_FILE"
    fi
    JWT_SECRET="$(cat "$JWT_SECRET_FILE")"
    export JWT_SECRET
  fi
  # CRON_SECRET: when missing or a default, the built-in scheduler generates one
  # at startup (src/lib/scheduler.ts), so it is no longer reported here.
  if [ -z "$ADMIN_PASSWORD" ] || [ "$ADMIN_PASSWORD" = "admin123" ] || [ "$ADMIN_PASSWORD" = "change-this-admin-password-in-production" ]; then
    INSECURE="${INSECURE}  - ADMIN_PASSWORD is missing or insecure\n"
  fi
  if [ -n "$INSECURE" ]; then
    echo ""
    echo "=========================================="
    echo " WARNING: INSECURE CONFIGURATION DETECTED"
    echo "=========================================="
    printf "%b" "$INSECURE"
    echo "Please update your .env file with secure random values before deploying to production."
    if [ "$STRICT_ENV_VALIDATION" = "true" ]; then
      echo "STRICT_ENV_VALIDATION=true -> startup aborted."
      exit 1
    fi
    echo "=========================================="
    echo ""
  fi
fi

# ── Switch Prisma provider based on DB_TYPE ──
DB_TYPE="${DB_TYPE:-sqlite}"
case "$DB_TYPE" in
  postgresql) PRISMA_PROVIDER="postgresql" ;;
  mariadb|mysql) PRISMA_PROVIDER="mysql" ;;
  mssql|sqlserver) PRISMA_PROVIDER="sqlserver" ;;
  *) PRISMA_PROVIDER="sqlite" ;;
esac

if [ "$PRISMA_PROVIDER" != "sqlite" ]; then
  echo "[0/3] Switching Prisma provider to $PRISMA_PROVIDER..."
  sed -i "s/provider = \"sqlite\"/provider = \"$PRISMA_PROVIDER\"/" /app/prisma/schema/*.prisma
  sed -i "s/provider = \"mysql\"/provider = \"$PRISMA_PROVIDER\"/" /app/prisma/schema/*.prisma
  sed -i "s/provider = \"postgresql\"/provider = \"$PRISMA_PROVIDER\"/" /app/prisma/schema/*.prisma
  sed -i "s/provider = \"sqlserver\"/provider = \"$PRISMA_PROVIDER\"/" /app/prisma/schema/*.prisma
  # Ensure Text columns for long values on non-SQLite DBs
  sed -i 's/value     String   @default("")$/value     String   @default("") @db.Text/' /app/prisma/schema/*.prisma
  sed -i 's/details     String?$/details     String?  @db.Text/' /app/prisma/schema/*.prisma
  sed -i '/releaseNotes/s/String?   @map/String?  @db.Text @map/' /app/prisma/schema/*.prisma
  sed -i '/rawMetadata/s/String?   @map/String?  @db.Text @map/' /app/prisma/schema/*.prisma
  sed -i '/  description.*@map("description")/s/String?   @map/String?  @db.Text @map/' /app/prisma/schema/*.prisma
  sed -i '/  cves.*@map("cves")/s/String?   @map/String?  @db.Text @map/' /app/prisma/schema/*.prisma
  sed -i '/aiSummary/s/String?   @map/String?  @db.Text @map/' /app/prisma/schema/*.prisma
  sed -i 's/^  summary           String?$/  summary           String?   @db.Text/' /app/prisma/schema/*.prisma
  sed -i '/findingsJson/s/String   @map/String  @db.Text @map/' /app/prisma/schema/*.prisma
  npx prisma generate 2>&1 | tail -1
fi

# Auto-remap SQLite path to Docker volume if needed
if echo "$DATABASE_URL" | grep -q "^file:" && ! echo "$DATABASE_URL" | grep -q "/app/data"; then
  export DATABASE_URL="file:/app/data/production.db"
  echo "      SQLite path remapped to: $DATABASE_URL"
fi

# Wait for external database to be ready (PostgreSQL, MySQL, MariaDB, MSSQL)
if [ "$PRISMA_PROVIDER" != "sqlite" ]; then
  echo "[1/3] Waiting for database to be ready..."
  RETRIES=0
  MAX_RETRIES=30
  # Never drop data silently on upgrade: --accept-data-loss is only passed when
  # the operator explicitly sets PRISMA_ACCEPT_DATA_LOSS=true (after a backup).
  PUSH_FLAGS=""
  if [ "${PRISMA_ACCEPT_DATA_LOSS:-false}" = "true" ]; then
    PUSH_FLAGS="--accept-data-loss"
  fi
  while true; do
    set +e
    PUSH_OUTPUT="$(npx prisma db push $PUSH_FLAGS 2>&1)"
    PUSH_STATUS=$?
    set -e
    if [ "$PUSH_STATUS" -eq 0 ]; then
      break
    fi
    if echo "$PUSH_OUTPUT" | grep -qiE "data loss|accept-data-loss"; then
      echo "$PUSH_OUTPUT"
      echo "ERROR: applying the schema would delete data. Back up the database, then"
      echo "       restart with PRISMA_ACCEPT_DATA_LOSS=true if the change is expected."
      exit 1
    fi
    RETRIES=$((RETRIES + 1))
    if [ "$RETRIES" -ge "$MAX_RETRIES" ]; then
      echo "$PUSH_OUTPUT" | tail -5
      echo "ERROR: Database not reachable after $MAX_RETRIES retries. Aborting."
      exit 1
    fi
    echo "      Database not ready yet... retry $RETRIES/$MAX_RETRIES"
    sleep 2
  done

  echo "      Database schema synced."
else
  run_sqlite_migrations() {
    echo "[1/3] Running database migrations..."
    set +e
    MIGRATE_OUTPUT="$(npx prisma migrate deploy 2>&1)"
    MIGRATE_STATUS=$?
    set -e

    if [ "$MIGRATE_STATUS" -eq 0 ]; then
      echo "      Migrations complete."
      return 0
    fi

    echo "$MIGRATE_OUTPUT"

    # Community sync rebuilds a single baseline migration (*_community_init).
    # If users keep an existing SQLite volume, this migration can fail once and then block startup with P3009.
    COMMUNITY_MIGRATION=""
    COMMUNITY_INIT_COUNT=0
    OTHER_MIGRATION_COUNT=0
    for dir in /app/prisma/migrations/*; do
      [ -d "$dir" ] || continue
      name="$(basename "$dir")"
      case "$name" in
        *_community_init)
          COMMUNITY_INIT_COUNT=$((COMMUNITY_INIT_COUNT + 1))
          COMMUNITY_MIGRATION="$name"
          ;;
        *)
          OTHER_MIGRATION_COUNT=$((OTHER_MIGRATION_COUNT + 1))
          ;;
      esac
    done

    if [ "$COMMUNITY_INIT_COUNT" -eq 1 ] && [ "$OTHER_MIGRATION_COUNT" -eq 0 ] && echo "$MIGRATE_OUTPUT" | grep -Eq "P3009|already exists|table .* exists"; then
      echo "      Detected existing SQLite schema with Community baseline migration."
      echo "      Repairing migration state for: $COMMUNITY_MIGRATION"
      npx prisma migrate resolve --rolled-back "$COMMUNITY_MIGRATION" >/dev/null 2>&1 || true
      npx prisma migrate resolve --applied "$COMMUNITY_MIGRATION"
      npx prisma migrate deploy
      echo "      Migrations complete (recovered)."
      return 0
    fi

    # A database created by the Community image keeps the Community migration
    # history (*_community_init / *_community_sync). The Pro image has its own
    # history, so `migrate deploy` replays it from the start and fails with
    # P3018 ("table users already exists"). Switch the database over: bring the
    # schema up to date without losing data, then record the Pro migrations as
    # applied in place of the Community ones.
    if [ "$COMMUNITY_INIT_COUNT" -eq 0 ]; then
      COMMUNITY_APPLIED="$(node /app/scripts/sqlite-community-migrations.mjs 2>/dev/null || true)"
      if [ -n "$COMMUNITY_APPLIED" ]; then
        echo "      Detected a database created by the Community edition: upgrading it to Pro."
        set +e
        UPGRADE_OUTPUT="$(npx prisma db push 2>&1)"
        UPGRADE_STATUS=$?
        set -e
        if [ "$UPGRADE_STATUS" -ne 0 ]; then
          echo "$UPGRADE_OUTPUT" | tail -5
          echo "ERROR: the Community database could not be upgraded to the Pro schema without losing data."
          echo "       Back up /app/data, then restart with the Pro image after checking the message above."
          return 1
        fi
        node /app/scripts/sqlite-community-migrations.mjs --forget >/dev/null
        for dir in /app/prisma/migrations/*; do
          [ -d "$dir" ] || continue
          npx prisma migrate resolve --applied "$(basename "$dir")" >/dev/null 2>&1 || true
        done
        if npx prisma migrate deploy; then
          echo "      Migrations complete (Community database upgraded to Pro)."
          return 0
        fi
      fi
    fi

    echo "ERROR: Prisma migrate deploy failed."
    return 1
  }

  run_sqlite_migrations

  # Safety net for databases whose schema drifted from the migration history
  # (Community releases used to rewrite their single baseline migration, so
  # columns added later were never created on existing installs). Without
  # --accept-data-loss, `db push` only applies changes that keep data;
  # otherwise it fails and we leave the database as it is.
  echo "      Checking for missing columns..."
  set +e
  REPAIR_OUTPUT="$(npx prisma db push 2>&1)"
  REPAIR_STATUS=$?
  set -e
  if [ "$REPAIR_STATUS" -ne 0 ]; then
    echo "$REPAIR_OUTPUT" | tail -5
    echo "      WARNING: schema check could not be applied automatically (see above)."
  fi
fi

echo "[2/3] Running database seed (sources, admin, settings)..."
tsx prisma/seed.ts
echo "      Seed complete."

echo "[3/3] Starting application server..."
exec node server.js
