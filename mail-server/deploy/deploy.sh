#!/usr/bin/env bash
# Deployment script for standalone Mail Server on mail.negbuy.tech (Ubuntu/Debian VPS).
# Usage:
#   sudo ./deploy/deploy.sh [--init-db] [--skip-provisioner]
#
# Run from the deployed mail-server directory (e.g. /srv/mail-server).
# Requires: node >= 20, npm, psql, systemd, and a completed .env file with REAL values.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERVICE_NAME="mail-api"
SERVICE_USER="${MAIL_API_USER:-mailappsvc}"
INIT_DB=false
SKIP_PROVISIONER=false

for arg in "$@"; do
  case "$arg" in
    --init-db) INIT_DB=true ;;
    --skip-provisioner) SKIP_PROVISIONER=true ;;
    *) echo "Unknown argument: $arg" >&2; exit 2 ;;
  esac
done

echo "==> Deploying Mail Server from: $APP_DIR"
cd "$APP_DIR"

# 1. Check prerequisites
for cmd in node npm psql systemctl; do
  command -v "$cmd" >/dev/null 2>&1 || { echo "Missing required command: $cmd" >&2; exit 1; }
done

if [[ ! -f ".env" ]]; then
  echo "ERROR: $APP_DIR/.env not found. Copy .env.example to .env and fill real values first." >&2
  exit 1
fi

# Reject obvious placeholder values
if grep -q "CHANGE_ME" ".env"; then
  echo "ERROR: .env still contains CHANGE_ME placeholder values. Replace them before deploying." >&2
  exit 1
fi

# Load DATABASE_URL and API_PORT safely for migration and health probe
set -a
# shellcheck disable=SC1091
source ".env"
set +a

: "${DATABASE_URL:?DATABASE_URL must be set in .env}"
: "${API_TOKEN:?API_TOKEN must be set in .env}"
: "${CRM_IDENTITY_SECRET:?CRM_IDENTITY_SECRET must be set in .env}"
API_PORT="${API_PORT:-3000}"

if [[ -z "${MAIL_SES_ENCRYPTION_KEY:-}" ]]; then
  echo "NOTE: MAIL_SES_ENCRYPTION_KEY is not set. Existing Postfix routing continues normally; set it before saving global Amazon SES SMTP credentials."
fi

# 2. Ensure dedicated unprivileged Linux service user exists (never add to _rspamd group!)
if ! id "$SERVICE_USER" >/dev/null 2>&1; then
  echo "==> Creating service user: $SERVICE_USER"
  useradd --system --no-create-home --shell /usr/sbin/nologin "$SERVICE_USER"
fi

# 3. Install dependencies & build TypeScript
echo "==> Installing dependencies (npm ci)"
npm ci

echo "==> Building TypeScript (npm run build)"
npm run build

# 4. Database backup reminder + schema / migration order
echo "==> Checking PostgreSQL connectivity"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "SELECT 1;" >/dev/null

if [[ "$INIT_DB" == "true" ]]; then
  echo "==> Applying base schema: schema.sql"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f schema.sql
fi

echo "==> Applying idempotent migrations in order: 001_crm_mail_features.sql -> 002_domain_ses_routing.sql -> 003_ses_aws_api_credentials.sql"
npm run migrate

# 5. Install restricted root-owned DKIM provisioner helper
if [[ "$SKIP_PROVISIONER" == "false" ]]; then
  echo "==> Installing restricted DKIM provisioner helper for user: $SERVICE_USER"
  chmod +x scripts/install-domain-provisioner.sh scripts/provision-domain.sh
  ./scripts/install-domain-provisioner.sh "$SERVICE_USER"
  echo "    Confirm DOMAIN_PROVISIONER=/usr/local/bin/provision-mail-domain-sudo is set in .env"
else
  echo "==> Skipping DKIM provisioner install (--skip-provisioner)"
fi

# 6. Secure file permissions (.env readable only by root and service user)
chown root:"$SERVICE_USER" ".env"
chmod 0640 ".env"
chown -R "$SERVICE_USER":"$SERVICE_USER" "$APP_DIR/dist"

# 7. Install & start systemd unit
echo "==> Installing systemd service: $SERVICE_NAME"
sed -e "s|__SERVICE_USER__|$SERVICE_USER|g" -e "s|__APP_DIR__|$APP_DIR|g" \
  deploy/mail-api.service > "/etc/systemd/system/${SERVICE_NAME}.service"

systemctl daemon-reload
systemctl enable "$SERVICE_NAME"
systemctl restart "$SERVICE_NAME"

# 8. Wait & verify local /healthz (does NOT prove external mail delivery!)
echo "==> Verifying local /healthz on 127.0.0.1:${API_PORT}"
sleep 2
curl -fsS "http://127.0.0.1:${API_PORT}/healthz"
echo ""
echo "==> Deployment complete (local API started)."
echo "IMPORTANT: This does NOT verify DNS, TCP/25, AWS SES, SNS, or external email delivery."
echo "Run signed /v1/health/ready and real inbound/outbound/reply tests from CRM before activating domains."
