# Master Production Deployment Guide — Consistent Archive Layout

## Exact ZIP Layout (Matches Every Script & systemd Unit Verbatim)

```text
crm/                              -> extract to /srv/crm
  package.json                    (root pnpm workspace manifest)
  pnpm-lock.yaml                  (reproducible workspace lockfile)
  pnpm-workspace.yaml             (packages: frontend, backend)
  .npmrc
  biome.json
  scripts/
  backend/                        (COMPLETE Express 5 API + multi-DB + Lead API + Mail proxy)
    package.json
    tsconfig.json
    .env.example
    src/
  frontend/                       (COMPLETE Next.js 16 frontend)
    package.json
    next.config.ts
    tsconfig.json
    .env.example
    src/
  deploy/crm/
    deploy-crm.sh                 (verifies layout, runs backup, pnpm --frozen-lockfile, typecheck, build, systemd)
    backup-crm.sh                 (mongodump + optional pg_dump + backend.env)
    rollback-crm.sh               (restores env + optional DB dumps + restarts services)
    nginx-crm.conf                (HTTPS TLS 1.2/1.3, 40m on /api/v1/mail/, 5m on /api/public/v1/leads/, 10m elsewhere)
    crm-backend.service
    crm-frontend.service

mail-server/                      -> extract to /srv/mail-server (separate VPS: mail.negbuy.tech)
  package.json
  package-lock.json               (reproducible npm ci lockfile)
  tsconfig.json
  .env.example
  *.ts                            (standalone Fastify API + LMTP + S3 + DKIM + retention worker)
  schema.sql                      (run FIRST)
  migrations/001_crm_mail_features.sql (run SECOND — includes mailapp GRANTs)
  scripts/                        (install-domain-provisioner.sh, provision-domain.sh)
  deploy/                         (deploy.sh, mail-api.service, nginx-mail.negbuy.tech.conf, guides)

MASTER-DEPLOYMENT-GUIDE.md
FINAL-TESTING-REPORT.md
```

## 1. Secret Generation (Run on Each Server, Never Commit)
```bash
openssl rand -hex 32   # CRM_CONFIG_ENCRYPTION_KEY (CRM only)
openssl rand -hex 32   # API_TOKEN (mail-server) == MAIL_API_TOKEN (CRM backend)
openssl rand -hex 32   # CRM_IDENTITY_SECRET (mail-server) == MAIL_CRM_IDENTITY_SECRET (CRM backend)
```

## 2. Deploy Standalone Mail Server (`mail.negbuy.tech`)
```bash
sudo mkdir -p /srv/mail-server
# Extract mail-server/ contents into /srv/mail-server
cd /srv/mail-server
cp .env.example .env
# Edit .env with REAL PostgreSQL (separate from CRM PG!), S3, IPv4, SNS ARN, and generated secrets
# Follow mail-server/deploy/POSTFIX-RSPAMD-LMTP-DKIM-SETUP.md first (roles, Postfix, Rspamd, Redis)
sudo ./deploy/deploy.sh --init-db   # omit --init-db if schema.sql was already applied
sudo cp deploy/nginx-mail.negbuy.tech.conf /etc/nginx/sites-available/mail.negbuy.tech
sudo ln -sf /etc/nginx/sites-available/mail.negbuy.tech /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d mail.negbuy.tech
# Follow mail-server/deploy/AWS-SES-SNS-SETUP.md
```

## 3. Deploy CRM Server (`crm.negbuy.tech`)
```bash
sudo mkdir -p /srv/crm
# Extract crm/ contents into /srv/crm
cd /srv/crm
cp backend/.env.example backend/.env
# Edit backend/.env with REAL MONGODB_URI, CRM_CONFIG_ENCRYPTION_KEY, PUBLIC_CRM_BASE_URL, MAIL_API_*
sudo ./deploy/crm/deploy-crm.sh
sudo cp deploy/crm/nginx-crm.conf /etc/nginx/sites-available/crm.negbuy.tech
sudo ln -sf /etc/nginx/sites-available/crm.negbuy.tech /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d crm.negbuy.tech
```

## 4. Rollback
- **CRM:** `sudo /srv/crm/deploy/crm/rollback-crm.sh /var/backups/crm-<TIMESTAMP> [--restore-mongo] [--restore-pg]`
- **Mail Server:** See `mail-server/deploy/BACKUP-AND-ROLLBACK.md`
- **Database Switching:** Additive copy only — switch back immediately via **Settings → Database Management → Migration History → Rollback**.

## 5. External Credentials Required Before Go-Live
1. SSH/VPS access for CRM & `mail.negbuy.tech` (static IPv4, TCP/25 open, PTR record on mail VPS)
2. MongoDB Atlas URI (or hosted MongoDB) for CRM control plane
3. Separate CRM PostgreSQL credentials & separate Mail Server PostgreSQL credentials (`mailapp`, `postfix_ro`)
4. AWS S3 bucket, region, IAM permissions (versioning enabled)
5. AWS SES production access, SMTP relay credentials, Easy DKIM CNAMEs (3 per domain), SNS Topic ARN
6. DNS provider access & CRM egress IP (for Nginx `/v1/` allowlist on `mail.negbuy.tech`)
