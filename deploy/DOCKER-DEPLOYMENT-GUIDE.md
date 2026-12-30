# Production Docker Deployment Guide — Ubuntu 24.04 VPS

Production-only Docker setup designed to coexist safely with existing websites, databases, and your existing **Docker Nginx** on external Docker network `frontend`.

## Network & Service Topology

| Service | Container Name | Networks | Exposed Ports | Publicly Published? |
| --- | --- | --- | --- | --- |
| Dedicated MongoDB 8 | `crm-mongodb` | `crm-internal` (`internal: true`) | `27017` (internal) | **NO** |
| CRM Backend | `negbuy-crm-backend` | `crm-internal`, `frontend` (external) | `4000` (internal) | **NO** |
| CRM Frontend | `negbuy-crm-frontend` | `frontend` (external) | `3000` (internal) | **NO** (routed via existing Docker Nginx) |
| Mail Server (separate VPS) | `negbuy-mail-api` | `host` (Linux VPS) | `3000`, `2424` (loopback) | **NO** (routed via Nginx HTTPS) |

> **Isolation guarantee:** Existing production websites, Docker Nginx, and existing database containers are never modified or restarted by these Compose files.

---

## Multi-Stage BuildKit Dependency Caching

BuildKit is enabled by default in Docker 23+ (or prefix with `DOCKER_BUILDKIT=1`):
- **Backend (`backend/Dockerfile`):** `pnpm install --store-dir /pnpm/store --frozen-lockfile --prod --filter backend...` runs in cached stage `deps` (`id=pnpm-crm-backend`). Editing `backend/src/` skips install completely.
- **Frontend (`frontend/Dockerfile`):** `pnpm install --store-dir /pnpm/store --frozen-lockfile --filter frontend...` (`id=pnpm-crm-frontend`) + `/app/frontend/.next/cache` mount (`id=next-build-cache`) keep deps cached and speed up incremental Next.js builds. Build `ARG`s sit after `COPY frontend ./frontend`.
- **Mail Server (`mail-server/Dockerfile`):** `npm ci` and `npm ci --omit=dev` share cache mount `id=npm-mail-server`. Editing `*.ts` skips both `npm ci` stages completely.

---

## 1. Initial Production Deployment (Ubuntu 24.04 VPS)

Verify the existing external Docker network `frontend` exists (do **not** overwrite it):
```bash
docker network inspect frontend >/dev/null && echo "OK: frontend network exists"
```

### A. Prepare `backend/.env` (never commit real secrets)
```bash
cp backend/.env.example backend/.env
# Generate strong random secrets:
openssl rand -hex 32   # CRM_CONFIG_ENCRYPTION_KEY
openssl rand -hex 32   # MAIL_API_TOKEN (must match mail-server/.env API_TOKEN)
openssl rand -hex 32   # MAIL_CRM_IDENTITY_SECRET (must match mail-server/.env CRM_IDENTITY_SECRET)
chmod 600 backend/.env
```
Edit `backend/.env` and fill in `CRM_CONFIG_ENCRYPTION_KEY`, `PUBLIC_CRM_BASE_URL`, and `MAIL_API_*` (if Mail Server is deployed). Keep `MONGODB_URI=mongodb://crm-mongodb:27017/erp_crm`.

### B. Start Dedicated MongoDB 8 + CRM Backend
```bash
docker compose -f backend/docker-compose.yml up -d --build
# Verify health internally (backend port 4000 is NOT published to the host):
docker compose -f backend/docker-compose.yml ps
docker compose -f backend/docker-compose.yml exec crm-backend \
  node -e "fetch('http://127.0.0.1:4000/health').then(r=>r.text()).then(console.log)"
```

### C. One-Time Secure Super Admin Bootstrap (No Default Credentials)
Automatic seeding on startup is **disabled**. Run once after MongoDB is healthy:
```bash
docker compose -f backend/docker-compose.yml exec \
  -e SUPER_ADMIN_EMAIL="you@negbuy.tech" \
  -e SUPER_ADMIN_PASSWORD="<strong-12+-char-password>" \
  -e SUPER_ADMIN_NAME="Super Admin" \
  crm-backend node --experimental-strip-types src/scripts/bootstrapAdmin.ts
```
*(Refuses weak/placeholder passwords and refuses to overwrite an existing user unless `--force` is explicitly appended.)*

### D. Build & Start CRM Frontend
`API_INTERNAL_URL` defaults to `http://negbuy-crm-backend:4000` (baked at build time for Next.js `/api/*` rewrites):
```bash
docker compose -f frontend/docker-compose.yml up -d --build
docker compose -f frontend/docker-compose.yml ps
docker compose -f frontend/docker-compose.yml exec crm-frontend \
  node -e "fetch('http://127.0.0.1:3000/login').then(r=>console.log(r.status))"
```

### E. Add Server Block in Your Existing Docker Nginx
Add a new site config (do not remove existing site configs) proxying your CRM domain to `http://negbuy-crm-frontend:3000`:
```nginx
server {
    listen 443 ssl http2;
    server_name crm.negbuy.tech;

    # Use your existing TLS cert paths managed on this VPS
    ssl_certificate     /etc/letsencrypt/live/crm.negbuy.tech/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/crm.negbuy.tech/privkey.pem;

    # Match backend limits (40m strictly for Mail Server attachment proxy, 10m elsewhere)
    client_max_body_size 10m;
    location /api/v1/mail/ {
        client_max_body_size 40m;
        proxy_pass http://negbuy-crm-frontend:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location / {
        proxy_pass http://negbuy-crm-frontend:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
Validate and reload Nginx safely:
```bash
docker exec <your-nginx-container> nginx -t && docker exec <your-nginx-container> nginx -s reload
```

---

## 2. Git Pull Rebuild Workflow (Rebuild Only What Changed)

```bash
git pull origin main

# Backend-only rebuild (skips pnpm install unless manifest/lockfile changed)
docker compose -f backend/docker-compose.yml up -d --build

# Frontend-only rebuild (skips pnpm install & reuses .next/cache)
docker compose -f frontend/docker-compose.yml up -d --build

# Mail Server-only rebuild (on mail.negbuy.tech VPS)
cd mail-server && docker compose -f docker-compose.yml up -d --build
```

---

## 3. Standalone Mail Server (`mail.negbuy.tech` VPS)
```bash
cd mail-server
cp .env.example .env && chmod 600 .env
# Apply SQL once on initial DB setup (separate DB from CRM PostgreSQL!):
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f schema.sql
npm run migrate
# (Runs migrations/001_crm_mail_features.sql then migrations/002_domain_ses_routing.sql in order.)
# Add MAIL_SES_ENCRYPTION_KEY (openssl rand -hex 32) to mail-server/.env if enabling optional domain-wise Amazon SES.
docker compose -f docker-compose.yml up -d --build
curl -fsS http://127.0.0.1:3000/healthz
```

---

## 4. Database Architecture Note (MongoDB Primary + Optional PostgreSQL)
- **MongoDB (`crm-mongodb:27017/erp_crm`)** is the required primary control-plane database (`users`, `auth`, `roles`, `sessions`, `emails`, `contacts`, `products`, `quotations`, audit logs, module mappings).
- **PostgreSQL** is optional and module-specific: administrators can configure an encrypted PostgreSQL connection and migrate/switch **`leads`** and **`tasks`** between MongoDB and PostgreSQL via **Settings → Database Management**.
- Switching `users`/`auth`/`emails`/`contacts`/`products`/`quotations` to PostgreSQL is currently locked in `backend/src/database/moduleRegistry.ts` because their Mongoose schemas/repositories do not yet have PostgreSQL equivalents.

## 5. MongoDB Backup Command
```bash
docker exec crm-mongodb mongodump --db erp_crm --archive --gzip > "crm-mongodb-$(date +%F-%H%M).archive.gz"
```
