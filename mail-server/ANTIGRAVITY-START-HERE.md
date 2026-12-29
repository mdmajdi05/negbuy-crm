# Antigravity start here

The supplied Mail Server backend has now been extended with the CRM APIs and migration. Read these files in order:

1. `CRM-MAILSERVER-IMPLEMENTATION-REPORT.md` — current endpoint list, deployment steps, CRM HMAC actor signing, SES SNS setup, test flows and honest deployment limitations.
2. `migrations/001_crm_mail_features.sql` — required database migration (run only after the original `schema.sql`).
3. `api.ts`, `domain-provisioning.ts`, `retention-worker.ts`, `inbound.ts`, `outbound.ts`, `s3.ts` — implementation.
4. `scripts/install-domain-provisioner.sh` and `scripts/provision-domain.sh` — restricted root helper for DKIM provisioning.
5. `examples/crm-mail-api-client.ts` — server-only CRM API client/signature example.
6. `frontend/` — UI preview/reference; it still uses demo data and is not connected to your real CRM authentication.

## Copy this instruction into Antigravity

You are given the existing Mail Server backend source, its new CRM integration APIs, the database migration, the UI preview, and the implementation report. Do not rebuild the mail server from scratch and do not replace the existing CRM.

First inspect the entire existing CRM codebase and this Mail Server project. Read `CRM-MAILSERVER-IMPLEMENTATION-REPORT.md` before changing anything.

Your job is to complete deployment validation and integrate this mail module into my existing CRM:

1. Run `npm ci`, `npm run migrate` after confirming the original `schema.sql` is already applied, then `npm run build`. Fix every real TypeScript/build/runtime issue and report exact test output. Do not claim tests passed if they were not run.
2. Configure the Mail Server on its own host and CRM on its own host. Keep `MAIL_API_BASE_URL`, `MAIL_API_TOKEN`, and `MAIL_CRM_IDENTITY_SECRET` server-only. Browser code must never call the Mail Server directly or receive secrets.
3. Add CRM server-side proxy routes using `examples/crm-mail-api-client.ts`. Authenticate the CRM session and enforce user, Admin and Super Admin permissions before signing every request. Scope all message/domain/mailbox data to the logged-in user's permissions.
4. Integrate the supplied UI preview into the existing CRM navigation and design system. Replace demo data with the actual Mail API endpoints. Do not show success states for unavailable or failed APIs.
5. Implement the domain wizard: add domain, show generated A/MX/SPF/Rspamd-DKIM/DMARC values, let Admin add the exact three SES Easy DKIM CNAME records from the real SES identity, verify each DNS record, retry DKIM provisioning, and activate only after all checks pass.
6. Install the restricted root-owned DKIM helper using `scripts/install-domain-provisioner.sh <mail-api-linux-user>`. Never expose or return the DKIM private key.
7. Implement domain-first inbox selection: All Domains / all mailboxes, one domain / all its mailboxes, or one selected mailbox. Include Inbox, Sent, Spam, Trash, search and pagination.
8. Implement message preview, Reply, Reply All, Forward and attachments. Reply must use the receiving mailbox derived by the Mail Server API. Compose must select an active From mailbox and must be permission-checked server-side.
9. Integrate retention settings (default OFF), protected senders, deleted emails, restore, cleanup preview/execute, Super Admin-only permanent purge and audit logs. Require typed confirmations for destructive operations.
10. Configure SES event publishing to the configured SNS topic and subscribe `/v1/webhooks/ses-sns`. Confirm SNS subscription. Test that Delivery and Bounce events update the correct sent message using `X-CRM-Message-ID` correlation.
11. Build the Mail Server health page with separate local dependency, DNS, inbound test, outbound test and reply test statuses. `/healthz` alone is not a full health check; `queued` is not delivered.
12. Run a real external inbound test (send from an unrelated Gmail/Outlook account to the mailbox), a real external outbound test, the reply-path test (`POST /v1/test/reply`), attachment test, spam test, DNS checks and role/permission tests. Use `GET /v1/domains/:id/readiness` to display the aggregated production-readiness result.
13. Before finishing, provide: files changed, migration result, environment variables, deployed API URL, endpoint matrix, real test evidence, failures/blockers and rollback instructions.

Important: this project does not have your real AWS account, DNS zone, server IP, SES production approval or deployed infrastructure in this workspace. Never invent those values. SES Easy DKIM CNAME values must come from the actual SES identity. Mark any test requiring those resources as pending until it has actually passed.
