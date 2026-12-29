# Backend deployment checklist for CRM integration

## 1. Apply database changes

For an existing database:

```bash
sudo -u postgres psql -d mailserver -f migration-001-crm-mail-management.sql
sudo -u postgres psql -d mailserver -f migration-002-retention-and-admin-deletion.sql
```

For a brand-new database, use `schema.sql` instead of the migrations. For an existing database, apply migration 001 first and migration 002 second.

## 2. Configure environment

Copy `.env.example` to `.env`, fill in the real PostgreSQL/S3 credentials, set a random `API_TOKEN` with at least 32 characters, set `MAIL_MX_HOST` to the actual inbound MX hostname, and ensure `DKIM_DIR` points to the Rspamd DKIM directory. Keep `.env` readable only by the mail service account.

## 3. Install/build on the mail host

```bash
npm ci
npm run build
```

The project source files are at the repository root. `tsconfig.json` and the `dev` script have been aligned with that layout.

## 4. DKIM/domain onboarding

For each newly added domain, after creating it through `POST /v1/domains`, run on the mail host:

```bash
sudo ./add-domain.sh example.com mail
```

The script generates the Rspamd key and public DNS TXT output. The API can read the public `.dns.txt` file for the DNS-record panel. The private DKIM key is not returned by the API. Then publish DNS, call `POST /v1/domains/:id/verify`, and activate with `POST /v1/domains/:id/activate` after all checks pass.

The Rspamd configuration in the supplied project uses selector `mail`; keep that selector unless the Rspamd config is deliberately changed as well.

## 5. Run and reverse proxy

```bash
npm start
```

Keep the API bound to localhost (the current `api.ts` does this). Put Nginx or another HTTPS reverse proxy in front of it. Do not expose PostgreSQL, Redis, or the LMTP listener publicly.

## 6. CRM integration security

The CRM browser must never receive `API_TOKEN`. Add Next.js route handlers/server actions which authenticate the logged-in CRM user, check their CRM role and domain/mailbox permissions, then call this API from the server with the bearer token. The current mail API token is a service credential, not an end-user identity or a replacement for CRM RBAC.

## 7. Validation still required on the real host

- Run `npm ci && npm run build` on the target host (dependency installation could not complete in the authoring environment).
- Apply the migration against a backup/staging copy first.
- Test DNS and real inbound/outbound flow with at least one domain and mailbox.
- Verify Postfix virtual domain/mailbox lookups and Rspamd DKIM signing.
- Test S3 permissions, attachments, message search, archive/restore and backup recovery.
- Configure SES identity and production sending access.
- Configure SES event publishing/SNS (or equivalent) before presenting Delivered/Bounced states in CRM; current `queued` means Postfix accepted the message only.


## 8. Retention worker and admin controls

The app starts an hourly retention worker. The policy is OFF by default; enable it from the CRM Retention Settings screen only after the admin chooses an age. The worker soft-deletes matching messages into the admin-visible Deleted Emails area and leaves S3 objects intact. Exact sender addresses in `retention_exempt_senders` are skipped.

The Next.js server must attach `x-crm-user-id` and `x-crm-role` after validating the logged-in CRM session. Admin-only endpoints reject other roles; permanent purge requires `super_admin`. Do not trust role headers supplied by the browser. Read `FRONTEND-INTEGRATION.md` for the route contract and cleanup workflow.

Permanent purge is a separate two-step operation: call preview, show the count/bytes, then submit the exact confirmation phrase. Only already soft-deleted messages are eligible. Purge removes S3 raw-message/attachment objects and database rows; keep backups and require Super Admin confirmation.
