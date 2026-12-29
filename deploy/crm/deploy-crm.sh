#!/usr/bin/env bash
# Production deploy script for CRM (expects extracted crm/ directory at APP_DIR, e.g. /srv/crm)
# Usage: sudo ./deploy/crm/deploy-crm.sh
# Safe to rerun: never deletes MongoDB or PostgreSQL data.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SERVICE_USER="${CRM_USER:-crmsvc}"

echo "==> Deploying CRM from: $APP_DIR"
cd "$APP_DIR"

# 1. Verify expected directory structure, manifests, and lockfile match the ZIP layout
for req in "package.json" "pnpm-lock.yaml" "pnpm-workspace.yaml" "backend/package.json" "frontend/package.json" "deploy/crm/crm-backend.service" "deploy/crm/crm-frontend.service"; do
  [[ -f "$req" ]] || { echo "ERROR: Missing required file: $APP_DIR/$req" >&2; exit 1; }
done

# 2. Check prerequisites
for cmd in node pnpm systemctl curl; do
  command -v "$cmd" >/dev/null 2>&1 || { echo "ERROR: Missing required command: $cmd" >&2; exit 1; }
done

# 3. Validate backend/.env exists and has no CHANGE_ME placeholders for critical keys
if [[ ! -f "backend/.env" ]]; then
  echo "ERROR: backend/.env missing. Copy backend/.env.example to backend/.env and fill real values." >&2
  exit 1
fi
for key in MONGODB_URI CRM_CONFIG_ENCRYPTION_KEY; do
  val="$(grep -E "^${key}=" backend/.env | head -n1 | cut -d= -f2- || true)"
  if [[ -z "$val" || "$val" == CHANGE_ME* ]]; then
    echo "ERROR: $key must be set to a real value in backend/.env" >&2
    exit 1
  fi
done

# Ensure frontend/.env.local or env sets API_INTERNAL_URL cleanly
if [[ ! -f "frontend/.env.local" && -f "frontend/.env.example" ]]; then
  echo "==> Creating frontend/.env.local from .env.example (no secrets)"
  cp frontend/.env.example frontend/.env.local
fi

# 4. Ensure dedicated unprivileged service user exists
if ! id "$SERVICE_USER" >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin "$SERVICE_USER"
fi

# 5. Pre-deploy backup (MongoDB + optional CRM PostgreSQL + env)
echo "==> Running backup script..."
chmod +x deploy/crm/backup-crm.sh deploy/crm/rollback-crm.sh
./deploy/crm/backup-crm.sh "$APP_DIR"

# 6. Install dependencies reproducibly with pnpm workspace lockfile
echo "==> Installing dependencies (pnpm install --frozen-lockfile)"
pnpm install --frozen-lockfile

# 7. Typecheck backend & frontend
echo "==> Running typechecks (pnpm run typecheck)"
pnpm run typecheck

# 8. Build Next.js frontend for production
echo "==> Building frontend (pnpm --filter frontend run build)"
pnpm --filter frontend run build

# 9. Lock down file permissions (secrets readable only by root and service user)
chown root:"$SERVICE_USER" backend/.env
chmod 0640 backend/.env
chown -R "$SERVICE_USER":"$SERVICE_USER" frontend/.next 2>/dev/null || true

# 10. Install & restart systemd units
echo "==> Installing systemd units"
sed -e "s|__SERVICE_USER__|$SERVICE_USER|g" -e "s|__APP_DIR__|$APP_DIR|g" \
  deploy/crm/crm-backend.service > /etc/systemd/system/crm-backend.service
sed -e "s|__SERVICE_USER__|$SERVICE_USER|g" -e "s|__APP_DIR__|$APP_DIR|g" \
  deploy/crm/crm-frontend.service > /etc/systemd/system/crm-frontend.service

systemctl daemon-reload
systemctl enable crm-backend crm-frontend
systemctl restart crm-backend
sleep 2
systemctl restart crm-frontend
sleep 3

# 11. Local liveness checks
echo "==> Checking local health endpoints"
curl -fsS http://127.0.0.1:4000/health
echo ""
curl -fsS -o /dev/null -w "frontend:/login -> HTTP %{http_code}\n" http://127.0.0.1:3000/login
echo "==> CRM deployment complete."
echo "Next: install deploy/crm/nginx-crm.conf, enable TLS with Certbot, and run live E2E acceptance tests."
