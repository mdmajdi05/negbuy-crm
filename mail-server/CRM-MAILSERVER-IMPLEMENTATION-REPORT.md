# Mail Server CRM Backend Implementation Report

This report accompanies the implementation added to the supplied mail-server source. It is a code handoff, not proof of deployment or external mail delivery.

## Added

- Idempotent SQL migration: `migrations/001_crm_mail_features.sql`.
- Domain onboarding APIs, restricted DKIM provisioner integration, DNS record storage and DNS verification.
- Manual SES Easy DKIM CNAME record registration (add the three exact CNAMEs from the SES identity screen; values are not guessed).
- Domain and mailbox listing, mailbox counts, mailbox activation/display-name update.
- Paginated unified inbox with domain/mailbox/folder/search filters.
- Reply and Reply All derive the sender mailbox from the original message; Forward carries attachments from S3.
- Retention settings (database default OFF), protected senders, hourly worker, soft-delete, restore, cleanup preview/execute.
- Super Admin-only permanent purge API with explicit confirmation and S3 object deletion.
- Audit log API.
- Dependency readiness checks for PostgreSQL, S3 write/read/delete, local Postfix SMTP, LMTP and Rspamd milter.
- Inbound, outbound and reply-path test workflows, plus per-domain production-readiness aggregation.
- Amazon SNS webhook with certificate/signature validation and configured TopicArn check for SES delivery/bounce events. Outbound messages include `X-CRM-Message-ID` for event correlation.
- TypeScript build configuration corrected to compile root-level source files.

## New Mail API endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/v1/health/ready` | Local dependency readiness |
| GET | `/v1/domains` | List domains |
| POST | `/v1/domains` | Create pending domain and generate available DNS records |
| POST | `/v1/domains/:id/provision` | Retry DKIM provisioning |
| GET/POST | `/v1/domains/:id/dns-records` | Read/add DNS records (SES CNAMEs included) |
| POST | `/v1/domains/:id/verify` | Resolve and compare DNS records |
| POST | `/v1/domains/:id/activate` | Activate only after provision + required DNS checks |
| PATCH | `/v1/domains/:id` | Disable domain (re-enable only through verified activation) |
| GET | `/v1/mailboxes` | List mailboxes with counts |
| GET | `/v1/domains/:id/mailboxes` | List mailboxes for a domain |
| POST | `/v1/mailboxes` | Create mailbox |
| PATCH | `/v1/mailboxes/:id` | Update display name / enable state |
| GET | `/v1/messages` | Unified paginated inbox |
| GET | `/v1/mailboxes/:address/messages` | Mailbox-specific paginated messages |
| GET | `/v1/messages/:id` | Message detail and short-lived attachment/raw download URLs |
| PATCH | `/v1/messages/:id` | Read/unread and folder move |
| POST | `/v1/send` | Send new email |
| POST | `/v1/messages/:id/reply` | Reply / Reply All from original mailbox |
| POST | `/v1/messages/:id/forward` | Forward message and attachments |
| GET/PATCH | `/v1/retention` | Retention settings |
| GET/POST/DELETE | `/v1/protected-senders` | Sender allowlist |
| GET | `/v1/deleted-messages` | Admin deleted-message view |
| POST | `/v1/deleted-messages/:id/restore` | Restore soft-deleted message |
| POST | `/v1/cleanup/preview` | Preview soft-delete candidate count |
| POST | `/v1/cleanup/execute` | Execute soft-delete |
| POST | `/v1/purge/preview` | Preview permanent purge |
| POST | `/v1/purge/execute` | Super Admin permanent purge |
| GET | `/v1/audit-logs` | Audit history |
| POST | `/v1/test/inbound` | Create external inbound test instruction |
| POST | `/v1/test/outbound` | Send external outbound test |
| POST | `/v1/test/reply` | Send a reply using the inbound message's receiving mailbox |
| GET | `/v1/test/runs/:id` | Check test result |
| GET | `/v1/domains/:id/readiness` | Aggregate DNS, provisioning, active mailbox and latest inbound/outbound/reply tests |
| POST | `/v1/webhooks/ses-sns` | Verify SNS notification and process SES event |
| POST | `/v1/events/delivery` | Optional HMAC-signed normalized delivery event adapter |

Existing endpoints remain: `/healthz`, `POST /v1/send`, mailbox message listing, message detail and message PATCH.

## Mandatory setup

1. Back up PostgreSQL and S3 before changing the schema.
2. Confirm the original `schema.sql` has already been applied and the `mailapp` / `postfix_ro` roles exist; the new migration extends that base schema.
3. Install packages with `npm ci` on the mail server.
4. Copy `.env.example` to `.env` and set real values. Never commit `.env`.
5. Apply migration: `npm run migrate`.
6. Build: `npm run build`.
7. Install the domain provisioner as a root-owned helper using the installer below.
8. Configure SES identity, Easy DKIM, SNS event destination and SNS TopicArn.
9. Configure CRM HMAC actor signing using the same `CRM_IDENTITY_SECRET`.
10. Deploy HTTPS reverse proxy and restrict public API ingress to CRM egress/VPN where possible. Allow the SNS webhook path for Amazon SNS with signature verification.
11. Run real inbound/outbound tests from external mailboxes before calling a domain production-ready.

## Restricted DKIM helper installation

Review and run the installer as root, passing the actual Linux user that runs the Mail API:

```bash
sudo ./scripts/install-domain-provisioner.sh mailappsvc
```

The installer creates a root-owned helper, a narrow sudo wrapper and a sudoers rule. The helper validates the domain and selector and returns only the public DKIM TXT record on stdout; the API process never reads the private DKIM key. Confirm the resulting rule with:

```bash
sudo visudo -cf /etc/sudoers.d/mail-domain-provisioner
```

Set `DOMAIN_PROVISIONER=/usr/local/bin/provision-mail-domain-sudo` and `RSPAMD_DKIM_DIR=/var/lib/rspamd/dkim`. Do not add the API service account to the `_rspamd` group because that group can read private signing keys.

## CRM actor signature contract

All mutating/admin-sensitive domain, mailbox, retention, protected-sender, deleted-message, cleanup, purge, audit and test operations require signed actor headers. Some read-only listing endpoints require only the service Bearer token; the CRM must still enforce its own user/domain/mailbox RBAC before returning their data. The CRM backend must authenticate its own session and role first, then sign the exact Mail API request. Signed actor context is required on admin mutations and sensitive admin views; read-only general lists still require the service Bearer token and must be permission-filtered by the CRM before rendering:

```ts
const timestamp = Date.now().toString();
const payload = `${timestamp}\n${method}\n${pathWithQuery}\n${actorId}\n${actorRole}`;
const signature = createHmac('sha256', process.env.MAIL_CRM_IDENTITY_SECRET!).update(payload).digest('hex');
headers: {
  Authorization: `Bearer ${process.env.MAIL_API_TOKEN}`,
  'x-crm-actor': actorId,
  'x-crm-role': actorRole, // admin or super_admin for admin endpoints
  'x-crm-timestamp': timestamp,
  'x-crm-signature': signature,
}
```

`pathWithQuery` must exactly match the URL path and query sent to the Mail API. Signature validity window is five minutes. The browser must never receive either secret. The CRM must enforce its own RBAC before signing; these headers are not a replacement for CRM session authorization.

## SES Easy DKIM + event setup

- Add the three exact Easy DKIM CNAME records shown for the domain in the SES console using `POST /v1/domains/:id/dns-records` with `recordType=CNAME` and `purpose` beginning `SES DKIM`.
- The DNS verifier checks those CNAME records. Domain activation requires three configured SES DKIM CNAME records as well as all configured required DNS records and successful Rspamd DKIM provisioning.
- Configure SES event publishing to an SNS topic and subscribe `https://mail-api.example.com/v1/webhooks/ses-sns`.
- Set `SES_SNS_TOPIC_ARN` to that exact topic ARN. Confirm the SNS subscription using the returned `subscribeUrl` from the SubscriptionConfirmation response.
- The webhook validates SNS certificate URL shape, downloads the Amazon SNS certificate over HTTPS, verifies the SNS signature and TopicArn, then maps SES event `mail.headers` header `X-CRM-Message-ID` to the RFC Message-ID stored in PostgreSQL.
- Test this on a real SES identity. If SES event publishing omits original headers, adjust the event correlation adapter before relying on delivery status.

## Important limitations / deployment-dependent items

- SES Easy DKIM CNAME values must come from the actual SES identity. This source does not call SES CreateEmailIdentity/VerifyDomainIdentity APIs; it accepts the real CNAMEs from the SES console/API and verifies DNS.
- SPF is generated as a suggested record. The DNS owner must merge it with any existing SPF record and ensure there is only one SPF TXT record.
- DNS checks use the resolver configured on the mail host. DNS propagation and external resolver consistency still need operational validation.
- `GET /v1/health/ready` checks dependencies from the Node process. It does not prove public TCP/25 reachability, Postfix queue health, SES account production access, recipient inbox placement, or end-to-end delivery.
- Inbound test requires an external mailbox to send the exact generated subject. Outbound and reply tests pass only after a verified SES Delivery event is correlated; `queued` is not delivered. Test runs expire after one hour if they do not complete.
- API still uses one service Bearer token. CRM must proxy every browser action server-side and enforce user/domain/mailbox permissions. Do not expose the service token.
- Retention is OFF by default in the database (`retention_settings.enabled=false`). The hourly scheduler is enabled by default but performs no deletions until an Admin turns retention on in CRM. Set `RETENTION_WORKER_ENABLED=false` as an emergency scheduler kill switch.
- Permanent purge removes S3 objects and DB rows; it is irreversible. API caps each purge execution at 1,000 messages; repeat only after reviewing the remaining preview.
- Production deployment has not been tested in this environment against your actual PostgreSQL, S3, Postfix, Rspamd, DNS or SES accounts.

## Build and migration commands

```bash
npm ci
cp .env.example .env
# Fill all real environment values before running:
npm run migrate
npm run build
npm start
```

Do not enable retention or activate a domain until its external DNS and real mail tests pass.

## Validation performed in this workspace

- All root TypeScript files passed TypeScript transpilation/syntax diagnostics.
- ZIP integrity check passed for the delivered project archive.
- `npm ci` timed out while fetching packages in this environment; therefore a full `tsc` type-check/build and runtime integration tests could not be completed here.
- PostgreSQL migration was not applied because no live PostgreSQL instance was available.
- No live AWS SES/SNS, S3, DNS, Postfix or Rspamd account/host was available; end-to-end delivery and DNS verification remain deployment acceptance tests.
