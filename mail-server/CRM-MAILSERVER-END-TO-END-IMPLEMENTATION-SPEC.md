> **Implementation update (2026-12-28):** The source now includes the backend work described in `CRM-MAILSERVER-IMPLEMENTATION-REPORT.md`: domain provisioning/DNS APIs, unified inbox, mailbox management, reply/forward, retention, protected senders, deleted mail, cleanup/purge, audit, health checks, inbound/outbound tests and SES SNS event handling. The deployment-dependent requirements and remaining external validation limits are documented in that report. Use the report as the current implementation/status source; earlier sections below describe the original design requirements.

# CRM + Separate Mail Server: End-to-End Implementation Specification

**Purpose:** Give the CRM/Antigravity developer a truthful implementation plan for connecting a separately hosted mail server to a separately hosted CRM. The UI preview in `frontend/` is a visual reference. It is not proof that all backend APIs or production mail flows are implemented.

## 1. Deployment architecture

- Mail server host: Postfix (public SMTP ingress), Rspamd + Redis, Node/Fastify API, PostgreSQL, S3-compatible object storage, and outbound relay through Amazon SES.
- CRM host: existing CRM application (Next.js or its current stack), CRM database/session/authentication, and server-side API proxy routes.
- Public mail API: `https://mail-api.example.com` through HTTPS reverse proxy to the Fastify API. The Fastify process currently listens on `127.0.0.1`.
- Public MX host: e.g. `mail.example.com` resolving to the mail server's public IP. MX traffic goes to Postfix on TCP 25, not to the CRM.
- CRM browser must call CRM routes, never the mail server with a secret token. CRM server routes call the mail API using a server-only Bearer token.
- PostgreSQL, Redis, S3 credentials, LMTP 2424 and internal Postfix services must not be exposed to the public browser/internet.

```text
Internet sender
   -> recipient domain MX DNS
   -> mail.example.com public IP:25
   -> Postfix -> Rspamd -> LMTP 127.0.0.1:2424
   -> Node inbound.ts -> PostgreSQL metadata + S3 raw email/attachments

CRM user browser
   -> CRM UI
   -> CRM server route (session + role + mailbox permission check)
   -> HTTPS mail API (Bearer service token)
   -> Fastify API -> PostgreSQL/S3

CRM compose/reply
   -> CRM server route
   -> POST /v1/send (or secure reply endpoint)
   -> Node outbound.ts -> local Postfix -> Amazon SES:587 -> recipient MX
```

## 2. What the supplied source actually implements today

Verified in `api.ts`, `inbound.ts`, `outbound.ts`, `schema.sql`, `config.ts`, and `add-domain.sh`:

- `GET /healthz`
- `POST /v1/mailboxes` (create mailbox only; its domain must already exist and be active in `domains`)
- `POST /v1/send`
- `GET /v1/mailboxes/:address/messages` (one mailbox at a time; folder/search/pagination)
- `GET /v1/messages/:id` (message detail and short-lived S3 URLs)
- `PATCH /v1/messages/:id` (read/unread and move to `inbox`, `sent`, `spam`, `trash`)
- Inbound SMTP path stores messages and attachments in S3 and metadata in PostgreSQL.
- `add-domain.sh` generates the Rspamd DKIM key, writes a public DNS TXT value file, inserts the domain in PostgreSQL and reloads Rspamd. It is a host-side shell script, not a CRM API.

**Not currently implemented as API endpoints in the supplied `api.ts`:** domain CRUD/onboarding, DNS verification, domain listing, mailbox listing/update/deactivation, unified cross-domain inbox, spam administration beyond folder filtering/move, secure reply-by-original-message endpoint, retention settings/worker, protected sender allowlist, deleted-message admin listing/restore, cleanup preview/execute, permanent purge, per-user RBAC, health/readiness checks for dependencies, SES delivery/bounce event processing, and audit log endpoints. Do not make the UI call invented endpoints and do not show fake success for them.

`GET /healthz` currently proves only that the Fastify process responds. It does not prove Postfix, Rspamd, PostgreSQL, S3, SES, DNS, or end-to-end mail delivery is working.

## 3. CRM configuration and secure connection setup

In the CRM host's secret/environment manager (not committed to Git):

```env
MAIL_API_BASE_URL=https://mail-api.example.com
MAIL_API_TOKEN=<long-random-secret-at-least-32-characters>
```

- Keep both values server-only. Do not use `NEXT_PUBLIC_` prefixes.
- Add a CRM server-side API client with timeout, no-store caching, typed response/error handling, and `Authorization: Bearer <MAIL_API_TOKEN>`.
- Browser calls `/api/mail/...` CRM routes only.
- CRM route validates the logged-in CRM session, then checks `super_admin`, `admin`, or mailbox/domain permissions from the CRM database. Never trust a role or mailbox ID sent by the browser.
- Add rate limits, CSRF protection for state-changing requests, request-size limits, audit logs, and secret rotation.
- Restrict mail API ingress at firewall/reverse proxy to CRM egress IPs where practical, while keeping HTTPS certificate validation enabled. If CRM egress IP is dynamic, use an authenticated private network/VPN or another strong network boundary.
- Do not enable permissive CORS as a substitute for server-side proxying.

## 4. Domain onboarding process inside the CRM

Build a guided wizard: **Add Domain -> Generate DNS Setup -> Publish DNS -> Verify -> Create Mailboxes -> Test -> Activate**.

### Step A — Admin enters domain

CRM screen fields: domain name, optional display label, selected mail server connection, and confirmation that the user controls DNS. Validate and normalize the domain (lowercase, no URL/path, IDNA handling, valid public domain). Prevent duplicate domain registration.

### Step B — Create pending domain on mail server

Required backend work:
- Add a domain state such as `pending_dns`, `dns_verified`, `active`, `error`, `disabled`.
- Add an authenticated admin API such as `POST /v1/domains` and `GET /v1/domains`.
- The API must create a pending DB record and enqueue a safe provisioning job. Do not execute arbitrary shell strings from an HTTP request.
- A restricted local worker on the mail host runs the equivalent of `add-domain.sh` with validated domain/selector, creates DKIM private key with safe permissions, reloads Rspamd, and returns only the public DNS TXT value. Never return the private key.
- Make provisioning idempotent: retrying the same domain must not overwrite an existing DKIM private key or create duplicate records.

### Step C — Show DNS records to copy to DNS provider

For the example setup in the supplied README, show records as server-generated values, not hard-coded universal values:

| Record | Host/name | Value / purpose |
|---|---|---|
| A | `mail` | Mail server public/static IP; resolves MX hostname |
| MX | `@` | `mail.<domain>` with priority 10; directs inbound mail to Postfix |
| TXT SPF | `@` | Example in README: `v=spf1 include:amazonses.com ~all`; merge with any existing SPF record rather than publishing multiple SPF records |
| SES DKIM | SES-provided CNAME records | Exact values from the configured SES region/identity |
| Rspamd DKIM | `<selector>._domainkey` | Public TXT value produced by `add-domain.sh` (default selector `mail`) |
| DMARC | `_dmarc` | Example monitoring policy `v=DMARC1; p=none; rua=mailto:dmarc@<domain>; fo=1`; ensure the reporting mailbox exists or use an approved reporting address |

Also confirm the mail hostname TLS certificate, public TCP 25 reachability, correct PTR/reverse DNS where provider permits, and SES identity/production sending approval. DNS values depend on the chosen host/SES region; never fabricate them.

### Step D — Verify DNS and activate

Required backend work:
- Add `POST /v1/domains/:id/verify` and `POST /v1/domains/:id/activate` (or equivalent job APIs).
- Verify A/AAAA for mail hostname, MX points to the intended host, SPF includes the actual sender, SES DKIM CNAMEs resolve, Rspamd DKIM TXT matches generated public key, and DMARC exists/has valid syntax.
- Display each record independently as `Pending`, `Found`, `Mismatch`, or `Error`, with last-checked time and expected/observed values.
- DNS propagation can take time. Provide a re-check action and do not mark a domain active just because a DNS lookup returned once from one resolver.
- Activate only when required checks pass and the mail host is ready. Preserve a clear manual override only for a Super Admin with an audit reason.

### Step E — Add mailboxes under the domain

After domain exists and is active, admin adds addresses such as `sales@domain.com`, `info@domain.com`, `support@domain.com` and display names. Add backend endpoints:
- `GET /v1/domains/:id/mailboxes` or `GET /v1/mailboxes`
- `POST /v1/mailboxes` (exists today)
- `PATCH /v1/mailboxes/:id` for active/display name changes
- safe disable/archive endpoint; avoid destructive cascade deletion.

Show mailbox status and message counts per folder. The current schema has `mailboxes` and messages, but current API does not list mailboxes or aggregate counts.

## 5. How inbound website emails reach the CRM

The CRM does not need to poll the website's contact form directly. The website must send its email to an address whose domain MX points to this mail server (e.g. `sales@domain.com`).

1. Website/contact form submits an email to `sales@domain.com` using its configured SMTP/provider or application mail transport.
2. Sender's mail server looks up MX for `domain.com`.
3. MX points to `mail.domain.com`; remote sender connects to the mail server's public IP on TCP 25.
4. Postfix accepts the recipient only if the domain/mailbox lookup in PostgreSQL says it is active.
5. Rspamd checks spam and authentication signals; Postfix passes accepted mail to the local LMTP listener.
6. `inbound.ts` parses the message, stores raw `.eml` and attachments in S3, and stores message metadata/body in PostgreSQL. It sets the spam folder based on `X-Spam-Status`.
7. CRM requests the mailbox messages through its server route and renders them in the selected mailbox or unified inbox.

If the website currently uses a third-party mailbox provider, do not change MX until you have planned migration/forwarding. MX determines where inbound mail is delivered. A web contact form can also send through SMTP to the mailbox, but its SMTP credentials and transport must be configured separately.

### Refresh / near-real-time behavior

- First implementation can refresh inbox lists on page open and poll every 15–30 seconds while the inbox is visible, with backoff when tab is hidden or errors occur.
- Better production option: add a signed mail-server webhook/event queue for `message.received`, `message.spam`, `message.sent`, and `message.delivery_status`, then notify CRM (or use SSE/WebSocket from CRM). Include event IDs, retries, signatures, and idempotency.
- Do not claim push/instant delivery until webhook/event processing is implemented.

## 6. Domain and mailbox selection behavior

Required UI selection model:

- `All Domains -> All Mailboxes`: combined inbox across every permitted domain/mailbox.
- `Domain A -> All Mailboxes`: all mailboxes under Domain A.
- `Domain A -> sales@domainA.com`: only that mailbox.
- `Domain A -> info@domainA.com`: only that mailbox.
- Folder filter inside each scope: Inbox, Sent, Spam, Trash/Deleted (based on actual implemented semantics), plus search/date filters.

Backend must support this efficiently. Add a paginated query API such as `GET /v1/messages?domainId=&mailboxId=&folder=&search=&before=&limit=` with strict permission scoping, or a set of explicit domain/mailbox inbox endpoints. The current endpoint only lists one mailbox at a time; CRM may temporarily aggregate multiple calls server-side, but this is inefficient and must be bounded/paginated. Never fetch all messages without pagination.

## 7. Reply, Reply All, Forward and Compose rules

### Reply safety

- When a user opens a received message, backend must expose the receiving mailbox address (the message's `mailbox_id` -> `mailboxes.address`).
- Reply must use that exact mailbox as `From`, even if user last composed from another account.
- Reply should populate recipient from original sender, subject with `Re:`, `In-Reply-To` with original `message_id`, and `References` with the original reference chain + message ID.
- Reply All should include original sender and eligible To/CC recipients, exclude the current sender mailbox, deduplicate addresses, and never leak BCC recipients (BCC is not visible in the received MIME headers).
- Forward should preserve original content/attachments only according to explicit user action and security policy.
- Preferred backend endpoint: `POST /v1/messages/:id/reply` and `POST /v1/messages/:id/forward`, where the mail server derives the sender mailbox from the original message. Do not trust a browser-supplied `from` for reply.
- Existing `POST /v1/send` supports `inReplyTo` and `references`, but does not enforce that `from` matches the mailbox that received the original email. Add enforcement before calling it from CRM.

### Compose

- User chooses Domain -> From mailbox (e.g. `sales@domain.com`) from only the active mailboxes they are authorized to use.
- Fields: To, CC, BCC, subject, rich-text/plain body, attachment upload, signature, send confirmation.
- Validate sender mailbox active and authorized server-side. Enforce max recipients/attachment count/size on backend.
- Save sent item and show truthful status. Current outbound status `queued` means local Postfix accepted it, not that the recipient received it.

## 8. Spam, trash, deleted, retention and audit

- Spam view must list `folder=spam`; spam/not-spam actions must move messages with server validation. Inbound currently uses the Rspamd-added `X-Spam-Status` header to set spam folder.
- `trash` is currently a message folder value supported by PATCH. Define whether Trash is reversible user deletion or admin-retention deletion; do not mix these concepts.
- Retention should default OFF. Add configurable age (e.g. 30 days), protected sender allowlist, hourly worker, soft-delete state, restore, admin deleted-message list, cleanup preview/execute, Super Admin-only permanent purge, and audit log. Preserve raw email and attachments in S3 during soft-delete. Purge S3 objects and DB records only after preview + explicit confirmation.
- The above retention/deleted-mail/admin APIs are not in current `api.ts`; implement DB migrations, APIs, worker, authorization, and tests before enabling those UI controls.

## 9. CRM routes and suggested API contract

Implement CRM server-side routes (names are examples; align to the CRM's existing conventions):

```text
GET    /api/mail/connection/status
GET    /api/mail/domains
POST   /api/mail/domains
GET    /api/mail/domains/:id/dns-records
POST   /api/mail/domains/:id/verify
POST   /api/mail/domains/:id/activate
GET    /api/mail/domains/:id/mailboxes
POST   /api/mail/mailboxes
PATCH  /api/mail/mailboxes/:id
GET    /api/mail/messages?domainId=&mailboxId=&folder=&search=&cursor=
GET    /api/mail/messages/:id
PATCH  /api/mail/messages/:id
POST   /api/mail/messages/:id/reply
POST   /api/mail/messages/:id/forward
POST   /api/mail/send
GET    /api/mail/retention
PATCH  /api/mail/retention
GET    /api/mail/protected-senders
POST   /api/mail/protected-senders
DELETE /api/mail/protected-senders/:id
GET    /api/mail/deleted
POST   /api/mail/deleted/:id/restore
POST   /api/mail/cleanup/preview
POST   /api/mail/cleanup/execute
POST   /api/mail/purge/preview
POST   /api/mail/purge/execute
GET    /api/mail/audit-logs
```

These are CRM proxy routes to be implemented; do not confuse them with currently existing mail-server endpoints. Create a backend endpoint matrix in the project README with `Implemented`, `In progress`, `Not implemented`, and test status.

## 10. Connection and operational status dashboard

Build a Mail Server Status page with separate checks, not one green light:

- CRM -> mail API HTTPS connection and auth (`/healthz` + authenticated API check)
- Node/Fastify process
- PostgreSQL connection/query
- S3 write/read/presign check
- Postfix service and public port 25 reachability
- Rspamd service and milter health
- LMTP listener reachable locally
- SES SMTP relay connection and SES identity/production status
- DNS A/MX/SPF/DKIM/DMARC checks per domain
- inbound test result with received message ID/time
- outbound test result and eventual delivery/bounce event
- last successful inbound/outbound timestamps, queue depth, error logs

Health states: `Healthy`, `Degraded`, `Not configured`, `Failed`, `Unknown`; display last checked time and actionable error. Never mark full mail setup complete from `/healthz` alone.

## 11. End-to-end acceptance test (must be run on deployed infrastructure)

For each domain:

1. Add domain through CRM; verify it appears as `Pending DNS`.
2. Copy generated DNS records into the authoritative DNS provider.
3. Wait for propagation and run Verify; confirm each expected record matches.
4. Activate domain only after checks pass.
5. Create `sales@domain.com` and `info@domain.com`; confirm Postfix lookup recognizes both.
6. From an unrelated external mailbox (e.g. a Gmail/Outlook test account), send to `sales@domain.com` with a unique subject and attachment.
7. Confirm Postfix logs show accepted delivery, Rspamd result is sensible, Node inbound stores the message, DB row exists, S3 raw object and attachment exist, and CRM Inbox displays it under the correct domain/mailbox.
8. Confirm All Domains view, one-domain view, and one-mailbox view show the correct scopes and counts.
9. Reply from the CRM; verify the outgoing From is exactly `sales@domain.com`, thread headers are correct, and message appears in Sent.
10. Send a new email from Compose using `info@domain.com`; verify From and Sent mailbox.
11. Send a known test message to Spam (or use a controlled Rspamd test) and verify it appears in Spam; test move-to-inbox.
12. Verify external delivery in recipient inbox and inspect SPF/DKIM/DMARC results. Do not treat API `queued` as delivered.
13. Test bounce to ensure delivery events are processed before showing `Bounced`/`Delivered` status.
14. Test retention/allowlist/restore/purge only after those backend features and migrations exist; verify Admin vs Super Admin access and audit records.
15. Restart mail API/Postfix/Rspamd and confirm services recover; test backup and restore of PostgreSQL and S3.

Only show **Setup Complete / Production Ready** when mandatory checks and the inbound/outbound acceptance tests pass. Otherwise show the exact failed/pending step.

## 12. Copy-ready Antigravity implementation instruction

Use the following prompt with Antigravity along with the entire mail-server source folder and the `frontend/` preview folder:

> You are implementing a production-grade CRM integration for a separately hosted mail server. Read the entire mail-server repository before changing code, especially `api.ts`, `inbound.ts`, `outbound.ts`, `schema.sql`, `config.ts`, `add-domain.sh`, `README.md`, `DEPLOYMENT-CRM.md`, `SEPARATE-SERVER-CRM-CONNECTION-GUIDE.md`, and this specification. The `frontend/` directory is a visual reference for the mail module, not a fully working backend.
>
> The CRM and mail server are deployed on different hosts. Do not connect the browser directly to the mail API, PostgreSQL, Redis, Postfix, or S3. Implement a server-side CRM API proxy that reads `MAIL_API_BASE_URL` and `MAIL_API_TOKEN` from server-only environment variables, authenticates the CRM session, checks roles and per-domain/per-mailbox permissions, and forwards requests to the mail server over HTTPS. Never expose the token in client bundles or `NEXT_PUBLIC_*` variables.
>
> First create an endpoint inventory comparing the current code with every endpoint the UI needs. Existing mail-server API endpoints are only: `GET /healthz`, `POST /v1/mailboxes`, `POST /v1/send`, `GET /v1/mailboxes/:address/messages`, `GET /v1/messages/:id`, and `PATCH /v1/messages/:id`. The `add-domain.sh` file is a host-side script, not a domain API. Do not invent that missing APIs already exist. Implement missing mail-server endpoints, database migrations, worker jobs, validation, audit logging, and tests as required.
>
> Implement domain onboarding as a safe wizard: enter domain -> create pending domain -> provision DKIM key on the mail host via a restricted local worker (never arbitrary shell execution from public HTTP input) -> return public DNS records only -> show A/MX/SPF/SES DKIM/Rspamd DKIM/DMARC values -> verify authoritative DNS/propagation -> activate domain -> create mailboxes -> run inbound and outbound test. Keep private DKIM keys server-side. Make provisioning idempotent and auditable. Preserve existing DNS records and warn about multiple SPF records; never tell users to publish two SPF TXT records.
>
> Implement mailbox/domain management and selection scopes: All Domains + All Mailboxes, one Domain + All Mailboxes, one Domain + one mailbox. Provide counts and paginated lists. Add a unified inbox API with permission filters; do not fetch every message without pagination.
>
> Implement Inbox, Sent, Spam, Trash, message detail, attachments, search, read/unread, Reply, Reply All, Forward and Compose. Reply must derive its From address from the original message's receiving mailbox on the server, not trust the browser. Set In-Reply-To and References correctly. Reply All must not reveal BCC. Compose must allow choosing only active, authorized From mailboxes. Store sent mail and show `queued` accurately as queued/accepted by local Postfix, not delivered.
>
> Implement signed delivery-event handling from SES (or the configured relay) before showing Delivered/Bounced. Implement inbound event notification or use bounded polling with backoff; do not claim instant push if not implemented. Show spam folder using actual backend folder state and allow controlled move-to-inbox.
>
> Implement retention OFF by default, age setting, protected sender allowlist, hourly soft-delete worker, Admin/Super Admin deleted-mail view, restore, cleanup preview/execute, Super Admin-only permanent purge with typed confirmation, S3 object deletion only during purge, and immutable audit events. Add safe domain/mailbox disable and prevent accidental cascading deletion of mail history.
>
> Add a Mail Server Status/Setup Checklist page with separate checks for API HTTPS/auth, PostgreSQL, S3, Postfix/public port 25, Rspamd, LMTP, SES, each domain's DNS, and real inbound/outbound test messages. `/healthz` alone is not proof of production readiness. Show `Healthy`, `Degraded`, `Pending`, `Failed`, and last checked time. Add actionable diagnostics.
>
> Keep the CRM UI consistent with the supplied `frontend/` preview, but integrate it into the existing CRM's layout, navigation, auth and design system rather than creating a second standalone app unless explicitly requested. Preserve the existing CRM code. Build migrations, API contracts, server-side routes, UI states, loading/error/empty states, audit trail, unit/integration tests, and deployment docs. Do not mark incomplete endpoints as working. Do not claim production-ready until the real server deployment passes the end-to-end acceptance tests in this specification.
>
> Work in phases and report each changed file, migration, new endpoint, environment variable, test command and any remaining blocker. Start with an implementation plan and endpoint gap matrix, then implement the backend contract, then CRM proxy, then UI wiring, then tests. Do not stop after producing mock screens.

## 13. Deployment values that the project owner must provide securely

- Mail API HTTPS hostname and certificate status.
- Mail server public/static IP and MX hostname.
- DNS provider access for each domain.
- SES region, verified domain identity, DKIM CNAME values, and production sending approval.
- CRM public origin and stable egress IP/private network option.
- Mail API token delivered through a secure secret manager (not chat, source control, or frontend code).
- CRM admin/super-admin test accounts and permitted test mailboxes.
- A test sender mailbox and external recipient inbox.

Never place real credentials, DKIM private keys, AWS secrets, or customer email content in this handoff document or Git repository.
