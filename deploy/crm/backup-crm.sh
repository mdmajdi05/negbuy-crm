#!/usr/bin/env bash
# Pre-deployment backup for CRM (MongoDB + optional CRM PostgreSQL + env configs)
set -euo pipefail
APP_DIR="${1:-/srv/crm}"
BACKUP_DIR="/var/backups/crm-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"
chmod 0700 "$BACKUP_DIR"

if [[ -f "$APP_DIR/backend/.env" ]]; then
  set -a
  source "$APP_DIR/backend/.env"
  set +a
  cp "$APP_DIR/backend/.env" "$BACKUP_DIR/backend.env"
  chmod 0600 "$BACKUP_DIR/backend.env"
fi

if command -v mongodump >/dev/null 2>&1 && [[ -n "${MONGODB_URI:-}" ]]; then
  echo "==> Backing up MongoDB..."
  mongodump --uri="$MONGODB_URI" --archive="$BACKUP_DIR/mongodb.archive.gz" --gzip
fi

if command -v pg_dump >/dev/null 2>&1 && [[ -n "${CRM_POSTGRES_URL:-}" ]]; then
  echo "==> Backing up CRM PostgreSQL..."
  pg_dump -Fc "$CRM_POSTGRES_URL" -f "$BACKUP_DIR/crm-postgres.dump"
fi

echo "==> Backup saved to: $BACKUP_DIR"
ls -lh "$BACKUP_DIR"
