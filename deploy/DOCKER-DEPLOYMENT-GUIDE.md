# Separate Docker Deployment Guide — Multi-Stage Caching, Staging & Production

Each service has its own multi-stage `Dockerfile`, `.dockerignore`, production `docker-compose.yml`, and staging `docker-compose.staging.yml` so you can deploy all 3 independently with fast incremental rebuilds.

| Service | Dockerfile | Prod Compose | Staging Compose | Build Context | Ports (Prod / Staging) |
| --- | --- | --- | --- | --- | --- |
| CRM Backend | `backend/Dockerfile` | `backend/docker-compose.yml` | `backend/docker-compose.staging.yml` | Repo root (`.`) | `127.0.0.1:4000` / `4001` |
| CRM Frontend | `frontend/Dockerfile` | `frontend/docker-compose.yml` | `frontend/docker-compose.staging.yml` | Repo root (`.`) | `127.0.0.1:3000` / `3001` |
| Mail Server | `mail-server/Dockerfile` | `mail-server/docker-compose.yml` | `mail-server/docker-compose.staging.yml` | `./mail-server` | `3000,2424` / `3010,2425` (`host`) |

> **Important:** Root `.dockerignore` excludes `mail-server/`, `.env*`, `node_modules/`, `.next/`, `dist/`, and ZIPs so secrets and unrelated apps never enter CRM image build layers.

---

## How Fast Incremental Rebuilds Work (Multi-Stage + BuildKit Cache)

Make sure BuildKit is enabled (default in Docker 23+, or prefix commands with `DOCKER_BUILDKIT=1`):

1. **Dependencies live in dedicated cached `deps` stages:**
   - Editing code inside `backend/src/`, `frontend/src/`, or `mail-server/*.ts` **completely skips** `pnpm install` / `npm ci` (`CACHED`).
   - Dependency installs only re-run when `package.json`, `pnpm-lock.yaml`, or `package-lock.json` actually changes.
2. **BuildKit cache mounts (`--mount=type=cache`) speed up even dependency/UI changes:**
   - **Backend (`pnpm-crm-backend`):** caches pnpm store (`/pnpm/store`) so adding 1 package only downloads the delta.
   - **Frontend (`pnpm-crm-frontend` + `next-build-cache`):** caches both pnpm store AND `/app/frontend/.next/cache` so Next.js only recompiles changed routes.
   - **Mail Server (`npm-mail-server`):** shared npm cache across `deps` and `prod-deps`.
3. **Code-only `COPY` layers sit last** so small edits rebuild the final image in seconds.
4. **Same `runner` stage for staging & prod:** prevents "works in staging, breaks in prod" drift.

---

## 1. CRM Backend (Separate Server)

**Production:**
```bash
cp backend/.env.example backend/.env
docker compose -f backend/docker-compose.yml up -d --build
# Optional Redis queue (set REDIS_URL=redis://redis:6379 in backend/.env):
# docker compose -f backend/docker-compose.yml --profile with-redis up -d --build
curl -fsS http://127.0.0.1:4000/health
```

**Staging (side-by-side port 4001):**
```bash
cp backend/.env.example backend/.env.staging
docker compose -f backend/docker-compose.staging.yml up -d --build
curl -fsS http://127.0.0.1:4001/health
```

---

## 2. CRM Frontend (Separate Server)

> **Build-time variable:** Next.js `rewrites()` evaluates `API_INTERNAL_URL` during `next build`. Because `ARG` is placed **after** `COPY frontend ./frontend`, changing the URL only re-runs `next build` while keeping deps & copy layers cached.

**Production:**
```bash
API_INTERNAL_URL=https://api.crm.negbuy.tech \
NEXT_PUBLIC_APP_NAME=ERP \
docker compose -f frontend/docker-compose.yml up -d --build
curl -fsS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/login
```

**Staging (side-by-side port 3001):**
```bash
API_INTERNAL_URL=https://staging-api.crm.negbuy.tech \
NEXT_PUBLIC_APP_NAME="ERP Staging" \
docker compose -f frontend/docker-compose.staging.yml up -d --build
curl -fsS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3001/login
```

---

## 3. Standalone Mail Server (`mail.negbuy.tech` VPS)

Completely independent of the CRM workspace (uses `mail-server/package-lock.json`).

**Production:**
```bash
cd mail-server
cp .env.example .env
# Apply SQL first (separate DB from CRM PG!):
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f schema.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/001_crm_mail_features.sql

docker compose up -d --build
curl -fsS http://127.0.0.1:3000/healthz
```

**Staging (side-by-side ports 3010 API / 2425 LMTP — use a separate staging DB/S3):**
```bash
cd mail-server
cp .env.example .env.staging
docker compose -f docker-compose.staging.yml up -d --build
curl -fsS http://127.0.0.1:3010/healthz
```

### Important Mail Server Docker Notes
- **`network_mode: host` (Linux VPS):** Lets the container reach host-installed **Postfix** (`127.0.0.1:25`), **Rspamd** (`127.0.0.1:11332`), and **PostgreSQL** (`127.0.0.1:5432`) while keeping API and LMTP strictly on loopback.
- **Bridge mode:** Remove `network_mode: host`, set `API_HOST=0.0.0.0` and `LMTP_HOST=0.0.0.0`, point `SMTP_RELAY_HOST` / `DATABASE_URL` to reachable host/container addresses, and map ports explicitly.
- **DKIM Provisioning:** `DOMAIN_PROVISIONER` (host `sudo` script writing `/var/lib/rspamd/dkim`) cannot run host `sudo` inside an unprivileged container. Run `scripts/provision-domain.sh` on the host directly, or use bare-metal `mail-server/deploy/deploy.sh` (`systemd`).
- **HTTPS:** Keep Nginx + Certbot on the host terminating TLS for `crm.negbuy.tech`, `api.crm.negbuy.tech`, and `mail.negbuy.tech`.
