# Centralized Amazon SES Setup (Optional Domain-Wise Routing)

This guide covers configuring **one centralized Amazon SES account, one AWS region, and one global SES SMTP credential pair** in Negbuy CRM while keeping **every domain independently routed** between your existing **Postfix** relay (`POSTFIX`, the default) and **Amazon SES** (`SES`).

> **Zero impact by default:** All existing domains (including `negbuy.tech`) and all newly added domains default strictly to `POSTFIX`. Inbound mail (`Postfix → Rspamd → Mail API → CRM`), MX records, and local Rspamd DKIM provisioning are completely untouched.

---

## 1. Architecture Overview

- **Application-level routing** inside `mail-server/outbound.ts` (`sendMail()`) reads `domains.outbound_mode` for the sender mailbox's domain:
  - `POSTFIX` (default) → existing local Postfix SMTP relay (`SMTP_RELAY_HOST:SMTP_RELAY_PORT`).
  - `SES` → centralized Amazon SES SMTP (`email-smtp.<region>.amazonaws.com:587`, `STARTTLS` required).
- **No silent fallback:** If a domain has `outbound_mode = 'SES'` and SES fails, `sendMail()` deletes the temporary S3 raw `.eml` object and returns HTTP `502` — it **never** retries through Postfix.
- **No global Postfix relay changes:** Postfix configuration on the host stays untouched.

---

## 2. Required Environment Variable (Mail Server Only)

Add **only** to the Mail Server's `.env` (never in frontend or CRM browser env, never committed):

```bash
# Generate a strong 32-byte key (64 hex chars):
openssl rand -hex 32

MAIL_SES_ENCRYPTION_KEY=<64-hex-char-or-32+-char-random-secret>
```

Without `MAIL_SES_ENCRYPTION_KEY`, the Mail Server still operates normally on Postfix; saving encrypted SES SMTP credentials returns HTTP `503` until this key is set.

---

## 3. Database Migration

`npm run migrate` now runs **both** idempotent migrations automatically in exact order (`001_crm_mail_features.sql` → `002_domain_ses_routing.sql`), and `deploy/deploy.sh` invokes `npm run migrate` automatically during deployment:

```bash
cd mail-server
npm run migrate
```

Or run migration `002` manually (only **after** `schema.sql` and `001_crm_mail_features.sql`; do **not** modify migration `001`):

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f mail-server/migrations/002_domain_ses_routing.sql
```

This migration is **idempotent** and:
- Adds `outbound_mode` (default `'POSTFIX'`), `ses_identity_status`, `ses_dkim_status`, `ses_dkim_tokens`, `ses_identity_created_at`, `ses_last_verified_at`, and `ses_setup_error` to `domains`.
- Creates the singleton `ses_settings` table for encrypted global SES SMTP credentials and connection health.
- Grants `SELECT, INSERT, UPDATE, DELETE` on `ses_settings` to `mailapp` when that role exists.

> **Legacy CRM email scope:** The separate `backend/src/services/mailer.ts` module powers only the legacy `/crm/emails` Gmail IMAP/SMTP workflow (`SMTP_HOST` / `SMTP_USER` / `APP_PASSWORD`). It is intentionally independent of the standalone Mail Server (`mail-server/outbound.ts`) and does not participate in centralized domain-wise SES routing.

---

## 4. Least-Privilege AWS IAM Permissions (SESv2 API)

Attach an IAM role to the Mail Server host (EC2 instance profile / ECS task role) — the SDK uses the standard AWS default credential chain with zero hardcoded IAM keys.

Minimum policy for domain identity creation & verification:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "NegbuyMailServerSesIdentityManagement",
      "Effect": "Allow",
      "Action": [
        "ses:GetEmailIdentity",
        "ses:CreateEmailIdentity"
      ],
      "Resource": "*"
    }
  ]
}
```

*(Optionally restrict `Resource` to `arn:aws:ses:<REGION>:<ACCOUNT_ID>:identity/*`.)*

---

## 5. Create Global SES SMTP Credentials

1. Open **AWS Console → Amazon SES → SMTP settings** in your chosen region (e.g., `ap-south-1` or `us-east-1`).
2. Click **Create SMTP credentials** (one credential pair covers **all** verified domains in that account and region).
3. Copy the **SMTP username** and **SMTP password** immediately (AWS shows the password only once).

---

## 6. Configure Global SES in Negbuy CRM

1. Navigate to **CRM → Mail Server → Domains & DNS**.
2. In **Global Amazon SES Settings**:
   - Enter **AWS Region** (e.g., `ap-south-1`).
   - Enter **SES SMTP Username** and **SES SMTP Password**.
   - Click **Save Configuration** (credentials are encrypted via AES-256-GCM; plaintext is never stored, logged, or returned to the browser).
   - Click **Test Connection** to verify `STARTTLS` authentication against `email-smtp.<region>.amazonaws.com:587`.

> Updating global SES settings increments `config_version` and immediately invalidates any cached SMTP transport.

---

## 7. Onboard a Domain for Amazon SES

1. Select the domain in **Domains & DNS** (it remains on `POSTFIX` during setup).
2. Click **Set up Amazon SES**:
   - Calls SESv2 `GetEmailIdentity`; if missing, calls `CreateEmailIdentity` with 2048-bit RSA Easy DKIM.
   - Retrieves the **3 actual AWS-generated DKIM tokens** and persists 3 `CNAME` records (`source = 'ses'`, `required = false` so existing Postfix DNS checks are unaffected).
3. Copy each of the 3 `CNAME` records and add them **manually** at your DNS provider (Cloudflare, GoDaddy, Route 53, etc.).
   - **Important:** DNS publishing is **not** automated.
   - Do **not** overwrite existing `MX`, `A`, `TXT` (SPF), Rspamd DKIM, or DMARC records.
   - Do **not** blindly add `include:amazonses.com` to SPF records for every domain unless intentionally configuring custom MAIL FROM / SPF.
4. Click **Verify Identity** until both **Identity** and **Easy DKIM** show `verified` (DNS propagation typically takes 2–30 minutes; AWS may take up to 72 hours).

---

## 8. Enable or Disable SES Per Domain

- Click **Enable SES** once all checks pass:
  - `MAIL_SES_ENCRYPTION_KEY` configured
  - Global AWS region & encrypted SMTP credentials configured
  - Live AWS SESv2 API authentication succeeds
  - Domain identity exists and is `verified`
  - Easy DKIM is `verified`
  - If anything is missing, CRM returns HTTP `409` and displays the exact list of blockers.
- Click **Disable SES** to switch `outbound_mode` back to `POSTFIX` **immediately** for new outgoing emails. Domain identity records and global SES credentials are preserved.

---

## 9. SES Sandbox vs Production Access

- New AWS SES accounts start in the **Sandbox**, which allows sending **only** to verified email addresses/domains (max 200 emails / 24h).
- Request **Production Access** in **AWS Console → Amazon SES → Account dashboard → Request production access** before enabling SES for real customer domains.

---

## 10. Troubleshooting

| Symptom | Likely Cause & Fix |
| --- | --- |
| `MAIL_SES_ENCRYPTION_KEY is not configured` (503) | Add a 64-hex-char random secret to Mail Server `.env` and restart `mail-api`. |
| `Test Connection` fails with auth error | Verify SMTP credentials belong to the **same** AWS region entered in CRM (SES SMTP passwords are region-specific). |
| `Set up Amazon SES` fails with `AccessDenied` | Attach `ses:GetEmailIdentity` and `ses:CreateEmailIdentity` to the host IAM role. |
| `Enable SES` blocked (409) | Read the exact blocker list shown in CRM; ensure all 3 CNAMEs are DNS-only (Cloudflare grey cloud, proxy OFF) and click **Verify Identity**. |
| Email fails after enabling SES (502) | SES rejected the send (e.g., Sandbox unverified recipient, suspended account, or bad credentials). CRM intentionally does **not** fall back to Postfix. Fix the root cause or click **Disable SES** to return to Postfix. |
