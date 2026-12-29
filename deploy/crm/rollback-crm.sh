#!/usr/bin/env bash
# Controlled rollback script for CRM backend/frontend & optional database restore.
# Usage:
#   sudo ./deploy/crm/rollback-crm.sh <BACKUP_DIR> [--restore-mongo] [--restore-pg]
set -euo pipefail

BACKUP_DIR="${1:?Usage: rollback-crm.sh /var/backups/crm-YYYYMMDD-HHMMSS [--restore-mongo] [--restore-pg]}"
RESTORE_MONGO=false
RESTORE_PG=false
for arg in "${@:2}"; do
  case "$arg" in
    --restore-mongo) RESTORE_MONGO=true ;;
    --restore-pg) RESTORE_PG=true ;;
    *) echo "Unknown flag: $arg" >&2; exit 2 ;;
  esac
done

[[ -d "$BACKUP_DIR" ]] || { echo "ERROR: Backup directory not found: $BACKUP_DIR" >&2; exit 1; }
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

echo "==> Stopping CRM services"
systemctl stop crm-frontend crm-backend || true

if [[ -f "$BACKUP_DIR/backend.env" ]]; then
  echo "==> Restoring backend/.env from backup"
  cp "$BACKUP_DIR/backend.env" "$APP_DIR/backend/.env"
  chmod 0640 "$APP_DIR/backend/.env"
  set -a
  # shellcheck disable=SC1091
  source "$APP_DIR/backend/.env"
  set +a
fi

if [[ "$RESTORE_MONGO" == "true" ]]; then
  [[ -f "$BACKUP_DIR/mongodb.archive.gz" ]] || { echo "ERROR: mongodb.archive.gz missing in backup" >&2; exit 1; }
  echo "==> Restoring MongoDB from $BACKUP_DIR/mongodb.archive.gz"
  mongorestore --uri="$MONGODB_URI" --archive="$BACKUP_DIR/mongodb.archive.gz" --gzip --drop
fi

if [[ "$RESTORE_PG" == "true" ]]; then
  [[ -f "$BACKUP_DIR/crm-postgres.dump" ]] || { echo "ERROR: crm-postgres.dump missing in backup" >&2; exit 1; }
  : "${CRM_POSTGRES_URL:?CRM_POSTGRES_URL must be set to restore PostgreSQL}"
  echo "==> Restoring CRM PostgreSQL from $BACKUP_DIR/crm-postgres.dump"
  pg_restore --clean --if-exists -d "$CRM_POSTGRES_URL" "$BACKUP_DIR/crm-postgres.dump"
fi

echo "==> Starting CRM services"
systemctl start crm-backend
sleep 2
systemctl start crm-frontend
sleep 2
curl -fsS http://127.0.0.1:4000/health
echo ""
echo "==> Rollback complete."
