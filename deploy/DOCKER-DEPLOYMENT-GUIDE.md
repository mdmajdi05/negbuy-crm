# Production Docker Deployment Guide — Separate Apps & Fast Incremental Caching

Each application has one optimized production `Dockerfile`, `.dockerignore`, and standalone `docker-compose.yml` so you can deploy and rebuild each app independently without affecting the others.

| Application | Dockerfile | Compose File | Build Context | Container Name | Loopback Binding |
| --- | --- | --- | --- | --- | --- |
| CRM Backend | `backend/Dockerfile` | `backend/docker-compose.yml` | Repo root (`.`) | `negbuy-crm-backend` | `127.0.0.1:4000` |
| CRM Frontend | `frontend/Dockerfile` | `frontend/docker-compose.yml` | Repo root (`.`) | `negbuy-crm-frontend` | `127.0.0.1:3000` |
| Mail Server | `mail-server/Dockerfile` | `mail-server/docker-compose.yml` | `./mail-server` | `negbuy-mail-api` | `127.0.0.1:3000` (API), `127.0.0.1:2424` (LMTP, `network_mode: host`) |

> **Port Note:** If CRM and Mail Server run on **separate servers** (the recommended setup: `crm.negbuy.tech` vs `mail.negbuy.tech`), there is zero port conflict. If you ever run CRM Frontend and Mail Server on the **same** Linux host, override `API_PORT` in `mail-server/.env` and `mail-server/docker-compose.yml` so both do not bind `127.0.0.1:3000`.

---

## How Dependency Caching & Fast Incremental Rebuilds Work

BuildKit is enabled by default in Docker 23+ (on older versions, prefix commands with `DOCKER_BUILDKIT=1`).

- **CRM Backend (`backend/Dockerfile`):**
  - Stage `deps` copies only workspace manifests (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `backend/package.json`, `frontend/package.json`) and runs `pnpm install --store-dir /pnpm/store --frozen-lockfile --prod --filter backend...` with BuildKit cache mount `id=pnpm-crm-backend`.
  - Normal edits under `backend/src/` hit the cached `deps` layer and skip `pnpm install` completely.
  - Dependency changes download only the delta from the cached pnpm store.
- **CRM Frontend (`frontend/Dockerfile`):**
  - Stage `deps` runs `pnpm install --store-dir /pnpm/store --frozen-lockfile --filter frontend...` with BuildKit cache mount `id=pnpm-crm-frontend`.
  - Stage `builder` reuses `/app/frontend/.next/cache` via BuildKit cache mount `id=next-build-cache` so Next.js only recompiles changed routes.
  - `API_INTERNAL_URL` and `NEXT_PUBLIC_APP_NAME` `ARG`s are declared **after** `COPY frontend ./frontend` so changing them keeps both `deps` and `COPY` cached.
- **Mail Server (`mail-server/Dockerfile`):**
  - Stages `deps` (`npm ci`) and `prod-deps` (`npm ci --omit=dev`) copy only `package.json` and `package-lock.json` and share BuildKit cache mount `id=npm-mail-server`.
  - Normal edits to `*.ts` skip both `npm ci` stages completely; only `tsc -p tsconfig.json` and the final `dist/` copy run.

---

## Secret & Build Context Safety

- Root `.dockerignore` excludes `.env`, `.env.*`, `node_modules`, `.next`, `dist`, `mail-server`, `deploy`, `scripts`, `*.zip`, tests, and docs from CRM image build contexts.
- `backend/.dockerignore`, `frontend/.dockerignore`, and `mail-server/.dockerignore` enforce matching exclusions at each app root.
- Runtime secrets are injected strictly via `env_file` (`backend/.env` and `mail-server/.env`) — never baked into image layers.
- Frontend receives no backend secrets or `env_file`.
- All containers run as non-root users (`node` or `nextjs`) with `no-new-privileges:true` and `cap_drop: [ALL]`.
- Internal ports bind strictly to `127.0.0.1` behind Nginx HTTPS reverse proxy.

---

## First-Time Production Setup

### 1. CRM Backend
```bash
cp backend/.env.example backend/.env
# Fill real MONGODB_URI, CRM_CONFIG_ENCRYPTION_KEY (min 32 chars), PUBLIC_CRM_BASE_URL, MAIL_API_*
docker compose -f backend/docker-compose.yml up -d --build
# Optional Redis queue (set REDIS_URL=redis://redis:6379 in backend/.env):
# docker compose -f backend/docker-compose.yml --profile with-redis up -d --build
curl -fsS http://127.0.0.1:4000/health
```

### 2. CRM Frontend
> **Build-time variable:** Next.js `rewrites()` evaluates `API_INTERNAL_URL` during `next build`. Rebuild the frontend container whenever the backend URL changes.
```bash
API_INTERNAL_URL=https://api.crm.negbuy.tech \
NEXT_PUBLIC_APP_NAME=ERP \
docker compose -f frontend/docker-compose.yml up -d --build
curl -fsS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/login
```

### 3. Standalone Mail Server (`mail.negbuy.tech` VPS)
```bash
cd mail-server
cp .env.example .env
# Fill real DATABASE_URL (separate from CRM PG!), S3_*, API_TOKEN, CRM_IDENTITY_SECRET, MAIL_PUBLIC_IPV4, SNS ARN

# Apply SQL first (once on initial DB setup):
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f schema.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/001_crm_mail_features.sql

docker compose -f docker-compose.yml up -d --build
curl -fsS http://127.0.0.1:3000/healthz
```

---

## Git Pull Deployment Workflow (Rebuild Only What Changed)

Always pull latest code first on the relevant server:
```bash
git pull origin main
```

### Backend-Only Rebuild (skips `pnpm install` if lockfile/package.json unchanged)
```bash
docker compose -f backend/docker-compose.yml up -d --build
curl -fsS http://127.0.0.1:4000/health
```

### Frontend-Only Rebuild (skips `pnpm install` and reuses `.next/cache`)
```bash
API_INTERNAL_URL=https://api.crm.negbuy.tech \
NEXT_PUBLIC_APP_NAME=ERP \
docker compose -f frontend/docker-compose.yml up -d --build
curl -fsS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/login
```

### Mail Server-Only Rebuild (skips `npm ci` if package*.json unchanged)
```bash
cd mail-server
docker compose -f docker-compose.yml up -d --build
curl -fsS http://127.0.0.1:3000/healthz
```

### Full Rebuild (when multiple apps or base images/dependencies changed)
Run only the apps hosted on that server:
```bash
# CRM server:
docker compose -f backend/docker-compose.yml up -d --build
API_INTERNAL_URL=https://api.crm.negbuy.tech NEXT_PUBLIC_APP_NAME=ERP \
  docker compose -f frontend/docker-compose.yml up -d --build

# Mail Server VPS:
docker compose -f mail-server/docker-compose.yml up -d --build
```

### Force Clean Rebuild (rare — e.g., corrupted cache or base Node security update)
```bash
docker compose -f backend/docker-compose.yml build --no-cache && docker compose -f backend/docker-compose.yml up -d
docker compose -f frontend/docker-compose.yml build --no-cache && docker compose -f frontend/docker-compose.yml up -d
docker compose -f mail-server/docker-compose.yml build --no-cache && docker compose -f mail-server/docker-compose.yml up -d
```

---

## Mail Server Operational Notes
- **`network_mode: host` (Linux VPS):** Reaches host-installed **Postfix** (`127.0.0.1:25`), **Rspamd** (`127.0.0.1:11332`), and **PostgreSQL** (`127.0.0.1:5432`) while keeping API and LMTP strictly on loopback.
- **Bridge mode:** Remove `network_mode: host`, set `API_HOST=0.0.0.0` and `LMTP_HOST=0.0.0.0`, point `SMTP_RELAY_HOST` / `DATABASE_URL` to reachable addresses, and map ports explicitly.
- **DKIM Provisioning:** `DOMAIN_PROVISIONER` (host `sudo` script writing `/var/lib/rspamd/dkim`) cannot run host `sudo` inside an unprivileged container. Run `scripts/provision-domain.sh` on the host, or use bare-metal `mail-server/deploy/deploy.sh` (`systemd`).
- **HTTPS:** Keep Nginx + Certbot on the host terminating TLS for `crm.negbuy.tech`, `api.crm.negbuy.tech`, and `mail.negbuy.tech`.
