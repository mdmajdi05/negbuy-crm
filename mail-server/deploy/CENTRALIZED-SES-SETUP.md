# Centralized Amazon SES Setup & Reference (Optional Domain-Wise Routing)

This document covers the architecture, APIs, database schema, encryption, routing rules, error handling, deployment sequence, and **future AWS configuration steps** (documented only — not executed) for centralized Amazon SES in Negbuy CRM.

> **Safety default:** Every existing domain (including `negbuy.tech`) and every newly added domain defaults strictly to **`POSTFIX`**. Inbound mail (`Postfix → Rspamd → Mail API → CRM`), MX records, and local Rspamd DKIM provisioning are completely untouched.

---

## 1. Architecture

- **One AWS account, one AWS region, one global SES SMTP credential pair** stored encrypted in PostgreSQL (`ses_settings` singleton row `id = 1`).
- **Application-level routing** inside `mail-server/outbound.ts` (`sendMail()`):
  - Reads `domains.outbound_mode` for the sender mailbox's domain on every send.
  - `POSTFIX` (default) → existing local Postfix SMTP relay (`SMTP_RELAY_HOST:SMTP_RELAY_PORT`, `ignoreTLS: true` on loopback).
  - `SES` → centralized Amazon SES SMTP (`email-smtp.<region>.amazonaws.com:587`, `STARTTLS` required).
- **Shared across all Mail Server outbound flows:** Compose (`POST /v1/send`), Reply / Reply All (`POST /v1/messages/:id/reply`), Forward (`POST /v1/messages/:id/forward`), and automated test sends (`POST /v1/test/outbound`, `POST /v1/test/reply`).
- **No silent fallback:** If a domain is set to `SES` and sending fails, the temporary S3 raw `.eml` object is deleted and HTTP `502` is returned. It never retries through Postfix.
- **No global Postfix relay modification:** Host Postfix configuration remains untouched.
- **Transport caching:** SES SMTP pooled transport is cached by `ses_settings.config_version` and immediately invalidated whenever global SES settings are saved.
- **Legacy CRM email scope:** `backend/src/services/mailer.ts` serves only the separate legacy `/crm/emails` Gmail IMAP/SMTP module (`SMTP_HOST` / `SMTP_USER` / `APP_PASSWORD`) and is outside the Mail Server SES routing scope.

---

## 2. Database Schema (`migrations/002_domain_ses_routing.sql`)

Executed automatically **after** `migrations/001_crm_mail_features.sql` by `npm run migrate` (and `deploy/deploy.sh`). Idempotent (`IF NOT EXISTS`, `ON CONFLICT (id) DO NOTHING`).

### Added Columns on `domains`
| Column | Type | Default | Constraint |
| --- | --- | --- | --- |
| `outbound_mode` | `text NOT NULL` | `'POSTFIX'` | `CHECK (outbound_mode IN ('POSTFIX', 'SES'))` |
| `ses_identity_status` | `text NOT NULL` | `'not_started'` | `not_started \| pending \| verified \| failed \| temporary_failure` |
| `ses_dkim_status` | `text NOT NULL` | `'not_started'` | `not_started \| pending \| verified \| failed \| temporary_failure` |
| `ses_dkim_tokens` | `text[] NOT NULL` | `'{}'` | Up to 3 actual AWS-generated Easy DKIM tokens |
| `ses_identity_created_at` | `timestamptz` | `NULL` | First identity setup timestamp |
| `ses_last_verified_at` | `timestamptz` | `NULL` | Last live AWS check timestamp |
| `ses_setup_error` | `text` | `NULL` | Redacted latest setup/verification error |

### Extended Table: `ses_settings` (singleton `id = 1`, migrations `002` + `003`)
| Column | Type | Purpose |
| --- | --- | --- |
| `id` | `integer PK` | Always `1` (`CHECK (id = 1)`) |
| `aws_region` | `text` | AWS SES region (e.g., `ap-south-1`, `us-east-1`) |
| `smtp_username_encrypted` | `text` | AES-256-GCM encrypted SMTP username |
| `smtp_password_encrypted` | `text` | AES-256-GCM encrypted SMTP password |
| `smtp_username_hint` | `text` | Safe masked display hint (e.g., `AKIA****MPLE`) |
| `credentials_configured` | `boolean NOT NULL` | `true` once encrypted SMTP username + password exist |
| `connection_status` | `text NOT NULL` | `not_configured \| configured \| healthy \| failed` |
| `connection_error` | `text` | Redacted last SMTP `verify()` failure reason |
| `last_tested_at` | `timestamptz` | Last SMTP connection test timestamp |
| `config_version` | `integer NOT NULL` | Incremented on every SMTP save to invalidate cached SMTP transport |
| `aws_access_key_id_encrypted` | `text` | *(003)* AES-256-GCM encrypted AWS IAM Access Key ID |
| `aws_secret_access_key_encrypted` | `text` | *(003)* AES-256-GCM encrypted AWS IAM Secret Access Key |
| `aws_access_key_hint` | `text` | *(003)* Safe masked display hint (e.g., `AKIA****5678`) |
| `aws_credentials_configured` | `boolean NOT NULL` | *(003)* `true` once encrypted IAM API credentials exist |
| `aws_connection_status` | `text NOT NULL` | *(003)* `not_configured \| configured \| healthy \| failed` |
| `aws_last_tested_at` | `timestamptz` | *(003)* Last `ses:GetAccount` API connection test timestamp |
| `aws_last_error` | `text` | *(003)* Redacted last AWS SES API failure reason |
| `aws_config_version` | `integer NOT NULL` | *(003)* Incremented on AWS API save/rotation/delete |
| `updated_at` / `updated_by` | `timestamptz` / `text` | Last modifier metadata |

Conditional least-privilege grants apply automatically when role `mailapp` exists. Domain status updates and SES DKIM CNAME persistence (`source = 'ses'`, `required = false`) execute atomically inside a PostgreSQL transaction.

---

## 3. Environment Variables (Mail Server Only)

| Variable | Required | Purpose |
| --- | --- | --- |
| `MAIL_SES_ENCRYPTION_KEY` | Optional until enabling SES | 64 hex chars (`openssl rand -hex 32`) or ≥32-char secret for AES-256-GCM credential encryption. |
| `DATABASE_URL` | Required | Standalone Mail Server PostgreSQL URI (separate from CRM PG). |
| `S3_BUCKET`, `S3_REGION` | Required | Raw `.eml` & attachment object storage. |
| `API_TOKEN` | Required (≥32 chars) | Bearer auth shared with CRM backend (`MAIL_API_TOKEN`). |
| `CRM_IDENTITY_SECRET` | Required in prod (≥32 chars) | HMAC actor signature secret shared with CRM backend (`MAIL_CRM_IDENTITY_SECRET`). |
| `SMTP_RELAY_HOST`, `SMTP_RELAY_PORT` | Defaults `127.0.0.1:25` | Existing local Postfix relay used when `outbound_mode = 'POSTFIX'`. |

Never expose `MAIL_SES_ENCRYPTION_KEY` or SES SMTP credentials in frontend code, logs, or API responses.

---

## 4. Encryption & Secret Protection

- **Algorithm:** AES-256-GCM (`v1:<ivBase64>:<authTagBase64>:<cipherBase64>`), random 12-byte IV per write.
- **Key derivation:** 64-char hex string decoded directly to 32 raw bytes; other ≥32-char secrets hashed via SHA-256 to 32 bytes.
- **Missing/weak key:** Throws HTTP `503` before saving credentials — plaintext is never persisted.
- **Rotated key:** `testSesSmtpConnection()` catches decryption failure, records `connection_status = 'failed'`, and returns `{ ok: false, error }` without throwing HTTP `500`.
- **Masking & redaction:** Only `smtpUsernameHint` (`AKIA****MPLE`) is returned to API clients; `sanitizeSesError()` redacts `password=`, `auth=`, and `AKIA`/`ASIA` access-key patterns.

---

## 5. API Endpoints

All Mail Server routes require Bearer token + signed HMAC `actorFor(req)`. Credential configuration and test endpoints are restricted strictly to **`SUPER_ADMIN`** (`super_admin`) with rate limiting (`10` test requests / `15` min). Domain-level SES identity & routing endpoints remain available to `ADMIN` and `SUPER_ADMIN` and never expose credentials.

| Mail Server Route | CRM Proxy Route | Method | Role | Description |
| --- | --- | --- | --- | --- |
| `/v1/ses/settings` | `/api/v1/mail/ses/settings` | `GET` | `SUPER_ADMIN` | Global SMTP + AWS API config status (masked hints only; no secrets) |
| `/v1/ses/settings` | `/api/v1/mail/ses/settings` | `PUT` | `SUPER_ADMIN` | Save region & optional encrypted SMTP creds; invalidates transport cache |
| `/v1/ses/test-connection` | `/api/v1/mail/ses/test-connection` | `POST` | `SUPER_ADMIN` | Rate-limited `STARTTLS` SMTP `verify()` against SES endpoint |
| `/v1/ses/aws-credentials` | `/api/v1/mail/ses/aws-credentials` | `PUT` | `SUPER_ADMIN` | Save or rotate encrypted AWS IAM API credentials (preserves SMTP config) |
| `/v1/ses/aws-credentials/test` | `/api/v1/mail/ses/aws-credentials/test` | `POST` | `SUPER_ADMIN` | Rate-limited real `ses:GetAccount` check against AWS SESv2 API |
| `/v1/ses/aws-credentials` | `/api/v1/mail/ses/aws-credentials` | `DELETE` | `SUPER_ADMIN` | Delete saved DB AWS API creds (preserves SMTP config & domain routing) |
| `/v1/domains/:id/ses` | `/api/v1/mail/domains/:id/ses` | `GET` | `ADMIN` / `SUPER_ADMIN` | Domain identity status, 3 DKIM CNAMEs, timestamps & enable blockers |
| `/v1/domains/:id/routing` | `/api/v1/mail/domains/:id/routing` | `GET` | `ADMIN` / `SUPER_ADMIN` | Domain `outboundMode` and readiness summary |
| `/v1/domains/:id/ses/setup` | `/api/v1/mail/domains/:id/ses/setup` | `POST` | `ADMIN` / `SUPER_ADMIN` | `GetEmailIdentity`; creates only if missing; saves 3 real CNAMEs transactionally |
| `/v1/domains/:id/ses/verify` | `/api/v1/mail/domains/:id/ses/verify` | `POST` | `ADMIN` / `SUPER_ADMIN` | Pulls live AWS verification & DKIM status and updates DB transactionally |
| `/v1/domains/:id/ses/enable` | `/api/v1/mail/domains/:id/ses/enable` | `POST` | `ADMIN` / `SUPER_ADMIN` | Validates all requirements (`409` + `blockers[]` if unmet); sets `outbound_mode='SES'` |
| `/v1/domains/:id/ses/disable` | `/api/v1/mail/domains/:id/ses/disable` | `POST` | `ADMIN` / `SUPER_ADMIN` | Reverts `outbound_mode='POSTFIX'` immediately; preserves identity & creds |

### AWS API Credential Resolution Order
1. **Encrypted PostgreSQL credentials** (`ses_settings.aws_credentials_configured = true`) — decrypted strictly inside `mail-server/ses.ts` using `MAIL_SES_ENCRYPTION_KEY`. If decryption fails, returns HTTP `503` / failed test immediately and **never silently falls back to environment variables**.
2. **Environment fallback** (only when `aws_credentials_configured = false`) — uses the default AWS SDK credential chain so existing deployments keep working during migration.
3. **Never uses SMTP credentials** as AWS IAM API credentials.

---

## 6. Domain Routing & Error Handling

| HTTP Status | Meaning |
| --- | --- |
| `400` | Invalid AWS region or partial SMTP username/password update. |
| `401` / `403` | Missing/invalid Bearer token, missing/expired HMAC signature, or non-admin role. |
| `404` | Domain or active sender mailbox not found. |
| `409` | Global SES region/credentials missing, or domain blocked from enabling SES (returns `blockers[]`: domain not active, missing key/region/creds, identity missing/unverified, or DKIM unverified). |
| `502` | AWS SESv2 API error, SMTP connection test failure, or SES rejected send (no Postfix fallback; S3 `.eml` cleaned up). |
| `503` | `MAIL_SES_ENCRYPTION_KEY` missing or shorter than 32 chars. |

---

## 7. Deployment Sequence (Safe Migration Order)

```bash
# 1. Back up PostgreSQL first (preserves existing SMTP settings & domains)
pg_dump -Fc "$DATABASE_URL" -f "mailserver-pre-003-$(date +%F-%H%M).dump"

# 2. Run ordered idempotent migrations (001 -> 002 -> 003)
cd mail-server
npm run migrate

# 3. Build & restart (bare-metal deploy.sh runs npm ci, build, and npm run migrate automatically)
# Docker: docker compose -f docker-compose.yml up -d --build
```

### Safe Migration From Environment Variables to Encrypted DB Credentials
1. Keep existing `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` in `mail-server/.env` initially. Do **not** regenerate `MAIL_SES_ENCRYPTION_KEY`.
2. Deploy migration `003` and the updated services. Confirm `SMTP Configuration` stays **Healthy** and existing domains stay on their current routes.
3. As **Super Admin**, open **CRM → Mail Server → Domains & DNS → Global Amazon SES Settings → B. AWS API Configuration**.
4. Enter the new least-privilege IAM user's Access Key ID & Secret Access Key and click **Save AWS API Configuration**.
5. Click **Test AWS API Connection** (`ses:GetAccount`). Only after it reports **healthy**, optionally remove stale `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` from `mail-server/.env`.

### Credential Rotation & Rollback
- **Rotate keys:** Click **Update/Rotate Credentials** in Section B (or **Save SMTP Configuration** in Section A), confirm the replacement dialog, and immediately click **Test AWS API Connection** / **Test SMTP Connection**.
- **Rollback to env fallback:** Click **Remove Saved Keys** in Section B (clears only the DB AWS API keys while preserving SMTP settings & domain routing).

---

## 8. Owner IAM Setup (Least-Privilege Policy)

1. Attach this minimal IAM policy (either via an EC2/ECS IAM role or a dedicated IAM user whose Access Key ID + Secret Access Key are saved in **Global Amazon SES Settings → B. AWS API Configuration** — never grant `AdministratorAccess`):
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "NegbuyMailServerSesAccountCheck",
         "Effect": "Allow",
         "Action": ["ses:GetAccount"],
         "Resource": "*"
       },
       {
         "Sid": "NegbuyMailServerSesIdentityManagement",
         "Effect": "Allow",
         "Action": ["ses:GetEmailIdentity", "ses:CreateEmailIdentity"],
         "Resource": "*"
       }
     ]
   }
   ```
   *(Optionally scope identity actions to `arn:aws:ses:<REGION>:<ACCOUNT_ID>:identity/*`.)*
2. Keep your existing global **SES SMTP credential pair** (separate from the IAM API keys above) in **Section A. SMTP Configuration**.
3. Keep `MAIL_SES_ENCRYPTION_KEY` in `mail-server/.env` (never regenerate it unless re-entering both SMTP and AWS API credentials).
4. Request **SES Production Access** (outside Sandbox) before enabling SES for customer domains.
5. In **CRM → Mail Server → Domains & DNS**:
   - Enter AWS region + SMTP credentials → **Save Configuration** → **Test Connection**.
   - On each domain you want on SES: click **Set up Amazon SES** → manually publish the 3 CNAME records (DNS-only / Cloudflare proxy OFF, without touching MX, Rspamd DKIM, or SPF) → **Verify Identity** → **Enable SES**.
   - Click **Disable SES** anytime to return that domain immediately to `POSTFIX`.
