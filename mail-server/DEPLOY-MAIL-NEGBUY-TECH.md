# Deploying `mail-server/` Separately on `mail.negbuy.tech`

This folder (`mail-server/`) is intentionally kept **completely separate** from the CRM (`frontend/` and `backend/`) so it can be deployed standalone on `mail.negbuy.tech` (Ubuntu/Debian Linux VPS with public static IPv4 and TCP port 25 open).

## 1. Copy Only `mail-server/` to the `mail.negbuy.tech` Server

Deploy this directory independently (exclude `node_modules/` and `dist/` when copying):

- Required base schema: `schema.sql` (must run **before** the migration, with `mailapp` and `postfix_ro` PostgreSQL roles created)
- CRM feature migration: `migrations/001_crm_mail_features.sql`
- Root-owned DKIM helper installer: `scripts/install-domain-provisioner.sh` + `scripts/provision-domain.sh`
- Example env template: `.env.example` → copy to `.env` and fill **real** values

## 2. Server Commands (on `mail.negbuy.tech`)

```bash
cd /srv/mail-server
npm ci
cp .env.example .env
# Edit .env with REAL values (DATABASE_URL, S3_BUCKET, S3_REGION, API_TOKEN, CRM_IDENTITY_SECRET, MAIL_HOSTNAME=mail.negbuy.tech, MAIL_PUBLIC_IPV4, SES_SNS_TOPIC_ARN)

# 1. Confirm base schema.sql is already applied (only once on fresh DB)
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f schema.sql

# 2. Apply CRM mail features migration
npm run migrate

# 3. Build TypeScript
npm run build

# 4. Install restricted root-owned DKIM provisioner (replace mailappsvc with actual Linux user)
sudo ./scripts/install-domain-provisioner.sh mailappsvc
sudo visudo -cf /etc/sudoers.d/mail-domain-provisioner

# 5. Start API + LMTP service (under systemd)
npm start
```

## 3. CRM Backend Environment (`backend/.env` — server-only)

Never put these in `frontend/.env` or any `NEXT_PUBLIC_*` variable:

```env
MAIL_API_BASE_URL=https://mail.negbuy.tech
MAIL_API_TOKEN=<EXACT same 32+ char token as mail-server API_TOKEN>
MAIL_CRM_IDENTITY_SECRET=<EXACT same secret as mail-server CRM_IDENTITY_SECRET>
```

## 4. AWS SES Easy DKIM + SNS Event Setup

1. Create/verify each sending domain identity in AWS SES (Easy DKIM, 2048-bit).
2. In CRM → **Mail Server → Domains & DNS**, copy the **3 exact CNAME records** from AWS SES Console and add them using **Add SES DKIM / DNS Record** with purpose starting with `SES DKIM`.
3. Add all generated `A`, `MX`, `SPF` (merge into existing single SPF record!), `Rspamd DKIM`, `DMARC`, and the 3 `SES DKIM` CNAME records at your DNS provider.
4. Create an Amazon SNS Topic in the same AWS region as SES.
5. Subscribe `https://mail.negbuy.tech/v1/webhooks/ses-sns` (HTTPS). Confirm subscription using the `subscribeUrl` returned by the webhook.
6. Set `SES_SNS_TOPIC_ARN` in `mail-server/.env` to that exact topic ARN and restart.
7. Configure a SES Configuration Set Event Destination publishing `Send`, `Delivery`, `Bounce`, `Complaint`, `Reject`, `DeliveryDelay` events to that SNS topic (with message headers included so `X-CRM-Message-ID` correlates accurately).

## 5. Fixes Applied to Supplied Source in This Workspace

1. `mail-server/migrations/001_crm_mail_features.sql`: Added conditional `GRANT SELECT, INSERT, UPDATE, DELETE` on all 6 new tables and `GRANT USAGE, SELECT` on both sequences (`audit_logs_id_seq`, `delivery_events_id_seq`) to `mailapp`.
2. `mail-server/api.ts`: Enforced signed CRM actor HMAC (`actorFor`) globally in `onRequest` across **all** protected `/v1/*` routes (including read-only, `PATCH /v1/messages/:id`, `POST /v1/send`, `reply`, `forward`). SNS webhook (`/v1/webhooks/ses-sns`) and delivery adapter (`/v1/events/delivery`) remain authenticated by SNS cert / `SES_EVENT_SECRET`.
3. `mail-server/api.ts`: Implemented `DELETE /v1/domains/:id/dns-records/:recordId` with admin auth, domain-ownership check (`AND domain_id=$1`), and audit log.
4. `mail-server/api.ts`: Fixed `inspectDnsRecord` bug for `host === "@"` and normalized MX record priority + trailing dot + case-insensitive hostname comparison (`compareMxRecord` / `normalizeExpectedMx`).
5. `mail-server/api.ts`: Added `sanitize-html` + `escapeHtml` for forwarded emails (`POST /v1/messages/:id/forward`) so plain-text notes and original HTML cannot inject scripts.
6. `mail-server/api.ts`: Added SQL-level `mailboxes` array filtering (`b.address = ANY($...::citext[])`) on `GET /v1/messages` (before `ORDER BY ... LIMIT` pagination) and `GET /v1/mailboxes`.
7. `mail-server/api.ts`: Added Fastify `text/plain` JSON parser for AWS SNS webhooks, PG `23505` conflict handling (`409`) on `PATCH /v1/messages/:id`, `delivery_events.message_id` FK correlation, duplicate DNS `409` handling, and non-secret readiness config flags.
8. `mail-server/outbound.ts`: Cleans up uploaded S3 `.eml` object if `transport.sendMail()` fails (prevents orphaned objects).
9. `mail-server/.env.example`: Created complete template with `MAIL_HOSTNAME=mail.negbuy.tech` (no invented keys/IPs).

### CRM Backend & Frontend Hardening
- `backend/src/app.ts`: Scoped `express.json({ limit: env.mailApiBodyLimit })` (default `40mb`) **only** to `/api/v1/mail/*`; unrelated CRM APIs remain at `10mb`.
- `backend/src/controller/crm/mailServer.controller.ts` & `routes`: Added `DELETE /api/v1/mail/domains/:id/dns-records/:recordId`, safe additive `POST /api/v1/mail/mailboxes/sync` (never deletes mailboxes/emails, preserves existing CRM departments, records audit log), and SQL-level `mailboxes` forwarding for non-admin pagination.
- `frontend/src/app/(protected)/crm/mail/`: Added DNS delete button + confirmation dialog, **Run Reply Test** card on Health & Setup, **Edit Display Name** modal and **Sync with CRM** button on Mailboxes.

## 6. Rollback

- **CRM:** Revert `backend/src/routes/index.ts`, `backend/src/config/env.ts`, `frontend/src/lib/modules.ts`, `frontend/src/components/layout/Sidebar.tsx`, `frontend/src/store/baseApi.ts`, and remove `backend/src/services/mailServerClient.ts`, `backend/src/controller/crm/mailServer.controller.ts`, `backend/src/routes/crm/mailServer.routes.ts`, `frontend/src/features/mail/mailApi.ts`, and `frontend/src/app/(protected)/crm/mail/`.
- **Mail Server DB:** Restore PostgreSQL backup taken before `migrations/001_crm_mail_features.sql`.
- **DNS:** Do not change `MX` records without a forwarding/rollback plan to the previous mail provider.
