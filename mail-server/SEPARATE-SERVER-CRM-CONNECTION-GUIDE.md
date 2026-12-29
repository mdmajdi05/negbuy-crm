> **Updated implementation:** The Mail Server source now contains the additional CRM APIs and migration. Follow `CRM-MAILSERVER-IMPLEMENTATION-REPORT.md` for the current endpoint list, environment values, CRM actor HMAC signing, DKIM provisioner and SES SNS event setup. The original sections below explain the two-server architecture; do not treat old endpoint-gap lists as current.

# Separate Mail Server + CRM Hosting: Frontend Connection Guide

## 1. Deployment model

The mail server and CRM are independent deployments. They do not need to share a VPS, hosting account, database, or private network, provided the CRM server can reach the mail API over HTTPS.

Example hostnames (replace with the real domains):

- CRM website: `https://crm.example.com`
- Mail API: `https://mail-api.example.com`

Request path:

```text
User's browser
  | HTTPS; CRM login/session cookie
  v
CRM frontend (Next.js)
  |
  | same-origin request to /api/mail/*
  v
CRM Next.js route handler (server-side)
  | 1. Validate CRM session
  | 2. Check CRM role and mailbox/domain access
  | 3. Add Mail API bearer token from server environment
  | HTTPS
  v
Mail Server API (Fastify) on separate server
  |-- PostgreSQL
  |-- S3-compatible object storage
  |-- Postfix / Rspamd / Redis
  `-- Amazon SES outbound relay
```

**Do not connect the browser directly to the Mail API.** Do not connect the CRM frontend directly to PostgreSQL, S3, Postfix, Rspamd, Redis or LMTP.

## 2. What each hosting/server must provide

### Mail server hosting

1. Deploy the mail-server project and its dependencies on the mail-server VPS.
2. Keep the Fastify API bound to localhost/private interface where possible (the supplied config binds to `127.0.0.1`).
3. Put Nginx/Caddy/another reverse proxy in front of the API and expose HTTPS on port 443.
4. Point DNS `A`/`AAAA` for `mail-api.example.com` to the mail server's public IP. Configure TLS certificate renewal.
5. Allow inbound TCP 443 to the reverse proxy. Keep PostgreSQL, Redis, LMTP 2424, and internal SMTP ports off the public internet unless a separately secured design requires otherwise.
6. Configure the backend environment: `DATABASE_URL`, `S3_BUCKET`, `S3_REGION`, optional `S3_ENDPOINT`, `API_TOKEN` (at least 32 characters), `API_PORT`, `LMTP_PORT`, `SMTP_RELAY_HOST`, `SMTP_RELAY_PORT`, and `MAX_MESSAGE_MB` as applicable. Keep credentials on the mail server only.
7. Verify `/healthz` through the public HTTPS hostname.
8. Give the CRM developer the public HTTPS API base URL, a dedicated API token, the live endpoint list, and test mailbox addresses. Share the token through a password manager/secret manager, not chat, email, source control, or a ticket.

### CRM hosting

1. Deploy the Next.js CRM normally on its own hosting/server.
2. Set the Mail API URL and token as server-only environment variables (section 3).
3. Implement Next.js route handlers under `/api/mail/*` as a secure proxy to the Mail API.
4. Require a valid CRM login/session on every route handler.
5. Check the CRM user's role and the user's permitted domain/mailbox scope before forwarding a request.
6. Never send the Mail API token to the browser and never use a `NEXT_PUBLIC_` variable for it.

## 3. CRM environment variables

Set these in the CRM hosting provider's server environment settings, then redeploy/restart the CRM:

```env
MAIL_API_BASE_URL=https://mail-api.example.com
MAIL_API_TOKEN=REPLACE_WITH_SECRET_TOKEN
```

`MAIL_API_BASE_URL` is the origin only; the helper below adds `/v1`. Do not put a trailing `/v1` in the variable. Do not prefix either variable with `NEXT_PUBLIC_`.

Use separate values for local development, staging and production. For local development, a developer can use a private tunnel or a staging mail API; do not expose an unprotected local API to the internet.

## 4. Server-only API helper for Next.js

Install/use the `server-only` package if it is not already present. Create `src/lib/mail-api.ts` (adjust path to the CRM project structure):

```ts
import 'server-only';

const baseUrl = process.env.MAIL_API_BASE_URL;
const token = process.env.MAIL_API_TOKEN;

if (!baseUrl || !token) {
  throw new Error('Mail API environment variables are not configured');
}

export async function mailApi<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  if (!path.startsWith('/')) throw new Error('Mail API path must start with /');

  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/v1${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...init.headers,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    // Log status/correlation details server-side; never log token or message body.
    throw new Error(`Mail API request failed with HTTP ${response.status}`);
  }
  return payload as T;
}
```

The helper is only a transport helper. Each route handler must still authenticate the CRM session and enforce permissions. Never create a generic unauthenticated `/api/mail/[...path]` pass-through route.

## 5. Existing backend endpoints available to connect today

The following paths were verified in the supplied backend `api.ts`. They are the only currently implemented CRM-facing routes in that source.

| CRM action | Method and Mail API path | Notes |
|---|---|---|
| API health | `GET /healthz` | Public health response; not user data |
| Create mailbox | `POST /v1/mailboxes` | Domain must already exist and be active |
| Send email | `POST /v1/send` | Accepts recipients, text/html and base64 attachments |
| List one mailbox's messages | `GET /v1/mailboxes/{address}/messages` | Query: `folder`, `limit`, `before`, `search` |
| Read message | `GET /v1/messages/{uuid}` | Includes body, temporary raw-email URL and attachment download URLs |
| Update message | `PATCH /v1/messages/{uuid}` | Currently supports `isRead` and folder `inbox`, `sent`, `spam`, `trash` |

### Example calls from a Next.js route handler

List a mailbox's inbox:

```ts
const result = await mailApi(
  `/mailboxes/${encodeURIComponent(address)}/messages?folder=inbox&limit=50`,
);
```

Send an email:

```ts
const result = await mailApi('/send', {
  method: 'POST',
  body: JSON.stringify({
    from: 'sales@example.com',
    to: ['customer@example.net'],
    subject: 'Follow-up',
    text: 'Hello, following up on our discussion.',
  }),
});
```

Mark a message read:

```ts
await mailApi(`/messages/${messageId}`, {
  method: 'PATCH',
  body: JSON.stringify({ isRead: true }),
});
```

These are server-side examples. Browser components should call the CRM's own `/api/mail/...` route handlers, not these Mail API URLs.

## 6. Frontend-to-CRM route mapping

Create CRM route handlers such as:

```text
GET  /api/mail/mailboxes/[address]/messages
GET  /api/mail/messages/[id]
PATCH /api/mail/messages/[id]
POST /api/mail/send
POST /api/mail/mailboxes
```

Each handler should:

- Verify the CRM session using the CRM's existing auth provider.
- Check role and domain/mailbox access on the server.
- Validate and normalize input; do not trust a mailbox address merely because the browser supplied it.
- Call the corresponding Mail API path using `mailApi()`.
- Return a controlled JSON response to the browser.
- Handle `400`, `401`, `404`, `409`, `502` and `500` safely.
- Avoid logging bearer tokens, email bodies, attachment contents, or signed S3 URLs.

The existing Mail API has one global `API_TOKEN`, not individual CRM user tokens or built-in Admin/Super Admin role enforcement. Until backend RBAC is implemented, CRM route handlers must enforce the CRM user's access before making API calls. Do not expose destructive operations through the current global-token API.

## 7. CORS, DNS, TLS and network rules

Because the browser talks to the CRM origin and the CRM server talks to the Mail API, **browser CORS is normally not needed** for this design. The CRM server-to-server request is not governed by browser CORS. Do not solve connectivity by opening permissive `Access-Control-Allow-Origin: *` rules.

Required:

- Valid public DNS record for the Mail API hostname.
- Valid TLS certificate and HTTPS reachable from the CRM hosting environment.
- Firewall permits CRM server outbound HTTPS (TCP 443) to the Mail API.
- Mail API reverse proxy forwards to the local Fastify API port.
- Request body limits support the configured email/attachment sizes end-to-end (CRM host, reverse proxy, Fastify and mail configuration).
- Use a long random API token and rotate it if exposed.

If the CRM host has fixed outbound IPs, optionally allowlist those IPs at the Mail API firewall/reverse proxy. If it does not, use token authentication, rate limiting and other suitable edge protections; do not assume an IP allowlist is possible.

## 8. Smoke tests after deployment

From a trusted terminal, test public health:

```bash
curl -i https://mail-api.example.com/healthz
```

Test authentication (replace placeholders; do not paste the token into shared logs):

```bash
curl -i https://mail-api.example.com/v1/mailboxes/sales%40example.com/messages \
  -H "Authorization: Bearer $MAIL_API_TOKEN"
```

Expected outcomes:

- `/healthz` returns HTTP 200 and `{"ok":true}` when the API is healthy.
- A protected route without a token returns HTTP 401.
- A protected route with a valid token returns data or a meaningful route-level error (for example, 404 for an unknown mailbox).
- CRM UI requests go to `https://crm.example.com/api/mail/...` (or relative `/api/mail/...`), never expose the mail API token in browser DevTools.

## 9. Features that cannot be wired until backend implementation is deployed

Do not create fake API calls for these features. The current source does not implement:

- Domain list/create/edit/verify/suspend APIs (domain registration currently uses server-side `add-domain.sh`).
- Mailbox list/update/disable/archive APIs.
- Unified inbox across mailboxes or domain-wide inbox.
- Draft storage and draft CRUD.
- A true archive folder (current PATCH folder values do not include `archive`).
- Retention settings API and scheduled retention worker.
- Protected sender allowlist and enforcement in deletion jobs.
- Soft-deleted mail listing, restore, cleanup preview/execute, permanent purge and audit APIs.
- Backend Admin/Super Admin RBAC and per-user/per-domain authorization.
- SES delivery, bounce and complaint event processing; `queued` is not proof of delivery.

The backend developer must implement and deploy these routes, publish their final request/response schemas, and then the frontend developer can wire those screens. Do not mark a feature complete just because its UI has been built.

## 10. Handover checklist

### Mail server owner gives CRM developer

- [ ] Production/staging Mail API HTTPS base URL.
- [ ] Dedicated API token via secure secret sharing.
- [ ] Confirmation that DNS and TLS are working.
- [ ] Endpoint availability list and API version.
- [ ] Test domain/mailbox addresses and test instructions.
- [ ] Attachment/message size limits.
- [ ] Contact for backend logs and incident support.

### CRM developer configures

- [ ] `MAIL_API_BASE_URL` and `MAIL_API_TOKEN` in server-side hosting environment.
- [ ] Server-only API helper.
- [ ] Authenticated Next.js route handlers.
- [ ] CRM role/domain/mailbox permission checks.
- [ ] UI loading, empty, error, pagination and attachment states.
- [ ] Safe email HTML rendering and signed attachment URL handling.
- [ ] Staging smoke tests before production rollout.

### Final acceptance

- [ ] Mail API token is absent from browser bundle, browser storage and client requests.
- [ ] Unauthenticated CRM users cannot access mail endpoints.
- [ ] Users cannot access mailboxes outside their permitted scope.
- [ ] Sending and receiving are tested end-to-end with real test accounts.
- [ ] No UI claims delivery based only on `queued`.
- [ ] Missing backend features are clearly marked unavailable until deployed.
