> **Implementation update:** Additional Mail Server APIs and the migration have now been added. Use `CRM-MAILSERVER-IMPLEMENTATION-REPORT.md` for the current endpoint matrix and deployment instructions. This handoff describes the original integration architecture and must not be used as the current missing-endpoint list.

# Frontend Developer Handoff — CRM Mail Server

This document explains exactly what the frontend developer receives from the mail-server backend, how to connect it, what is already implemented, and what must be completed in the backend before the corresponding UI can work.

## 1. System architecture

The CRM frontend must NOT connect directly to PostgreSQL, S3, Postfix, Rspamd, Redis, or LMTP.

```text
Browser (Next.js UI)
        |
        v
CRM Next.js server routes / server actions
        |  CRM session authentication + role checks
        |  MAIL_API_TOKEN kept only on server
        v
Mail Server REST API (Fastify, HTTPS)
        |
        +---- PostgreSQL (domains, mailboxes, message metadata)
        +---- S3 (raw .eml and attachments)
        +---- Postfix / Rspamd (SMTP receive/send pipeline)
        +---- Amazon SES (outbound relay)
```

The mail-server API is a private server-to-server API. The browser must call the CRM's own Next.js route handlers. Those handlers call the mail API and attach its bearer token. Never put the mail API token in a `NEXT_PUBLIC_*` variable or browser bundle.

## 2. Information the CRM developer needs from the backend owner

The backend owner must provide these values after deployment:

| Item | Example / requirement |
|---|---|
| Mail API base URL | `https://mail-api.example.com` (replace with actual URL) |
| API prefix | `/v1` |
| API authentication | `Authorization: Bearer <API_TOKEN>` |
| API token | Share securely with the CRM backend developer; never commit it |
| Environment | Development / Staging / Production base URLs |
| API status | Which endpoints in section 4 are live |
| Test mailboxes | At least one test mailbox per test domain |
| Test accounts | CRM user, Admin and Super Admin accounts for role testing |
| Upload limit | Current API body limit is 40 MiB; message limit is configured separately |
| Deployment contact | Person who can check mail API, Postfix, S3 and database logs |

The developer does not need direct database, S3, Postfix, Rspamd or server SSH credentials for normal frontend integration.

## 3. Environment variables in the CRM Next.js server

Set these only in the CRM server environment (not in browser code):

```env
MAIL_API_BASE_URL=https://mail-api.example.com
MAIL_API_TOKEN=replace-with-the-server-api-token
```

Example Next.js server-side helper:

```ts
// lib/mail-api.ts — server-only module
import 'server-only';

const baseUrl = process.env.MAIL_API_BASE_URL!;
const token = process.env.MAIL_API_TOKEN!;

export async function mailApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${baseUrl}/v1${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...init.headers,
    },
    cache: 'no-store',
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Mail API error (${response.status})`);
  }
  return payload as T;
}
```

All CRM route handlers must first authenticate the logged-in CRM user and check their CRM permissions. Do not accept a role or user ID sent by the browser as proof of permission.

## 4. Current backend API — verified from the supplied source code

These are the endpoints actually present in the supplied `api.ts`. Do not assume any other endpoint exists until the backend is updated and deployed.

### 4.1 Health check

`GET /healthz`

- No `/v1` prefix.
- No bearer authentication in the current source.
- Returns `{ "ok": true }`.
- Use only for server monitoring, not for CRM user data.

### 4.2 Create mailbox

`POST /v1/mailboxes`

Request:

```json
{
  "address": "sales@example.com",
  "displayName": "Sales Team"
}
```

Success: HTTP `201`, returns the created row with `id` and `address`.

Possible conflict: HTTP `409` if the domain is not registered/active or the mailbox already exists.

Important: the supplied API has no domain-create/list endpoint. Domains are currently registered by the server-side `add-domain.sh` script and DNS setup steps. A CRM Domain Management page requires additional backend APIs.

### 4.3 Send email

`POST /v1/send`

Request:

```json
{
  "from": "sales@example.com",
  "to": ["customer@example.net"],
  "cc": [],
  "bcc": [],
  "subject": "Quotation",
  "text": "Please find our quotation attached.",
  "html": "<p>Please find our quotation attached.</p>",
  "inReplyTo": "<original-message-id>",
  "references": ["<original-message-id>"],
  "attachments": [
    {
      "filename": "quotation.pdf",
      "contentType": "application/pdf",
      "contentBase64": "BASE64_FILE_CONTENT"
    }
  ]
}
```

Required: `from`, at least one `to`, `subject`, and at least one of `text` or `html`.

Limits in current API validation: up to 50 To, 50 CC, 50 BCC recipients; up to 10 attachments. Request body limit is 40 MiB. Actual mail size is also restricted by `MAX_MESSAGE_MB` and Postfix configuration.

Success response shape:

```json
{
  "id": "message-uuid",
  "messageId": "<generated-id@example.com>",
  "status": "queued"
}
```

`queued` means the local Postfix relay accepted the message. It does NOT prove final delivery to the recipient. Do not display a Delivered badge based only on this value.

### 4.4 List messages for one mailbox

`GET /v1/mailboxes/{email-address}/messages?folder=inbox&limit=50&before=2026-12-25T10:00:00.000Z&search=invoice`

Query parameters:

- `folder`: defaults to `inbox` (current database folders include inbox, sent, spam, trash).
- `limit`: 1–100, defaults to 50.
- `before`: optional ISO timestamp cursor.
- `search`: optional full-text search term.

Response shape:

```json
{
  "messages": [
    {
      "id": "message-uuid",
      "folder": "inbox",
      "from_addr": "sender@example.net",
      "from_name": "Sender Name",
      "to_addrs": [],
      "subject": "Invoice",
      "snippet": "Please see attached...",
      "is_read": false,
      "spam": false,
      "received_at": "2026-12-25T09:00:00.000Z",
      "status": "received",
      "has_attachments": true
    }
  ],
  "nextBefore": "2026-12-25T09:00:00.000Z"
}
```

Use `nextBefore` as the `before` value for the next page. This endpoint lists one mailbox at a time. A true cross-mailbox unified inbox needs a new backend endpoint.

### 4.5 Read one message

`GET /v1/messages/{message-uuid}`

Returns the message row, including body fields, plus:

- `rawUrl`: short-lived S3 download URL for the original `.eml`.
- `attachments`: array of attachment metadata and short-lived `downloadUrl` values.

Treat `html_body` as untrusted email content. Sanitize it, render it in a sandboxed iframe, and block remote images by default. Do not inject raw email HTML into the CRM page DOM.

### 4.6 Update read status / move folder

`PATCH /v1/messages/{message-uuid}`

Request examples:

```json
{ "isRead": true }
```

```json
{ "folder": "trash" }
```

Current accepted folder values are exactly: `inbox`, `sent`, `spam`, `trash`. `archive` is NOT currently accepted by the supplied API.

### 4.7 Common response handling

- `400`: validation error / invalid input.
- `401`: missing or invalid bearer token.
- `404`: message or sender mailbox not found (depending on route).
- `409`: mailbox cannot be created (duplicate or inactive/missing domain).
- `502`: local mail relay rejected outbound email.
- `500`: unexpected server error.

The exact message may vary. Show a safe, human-readable message to the CRM user and log request correlation details server-side. Do not expose secrets or stack traces.

## 5. Current backend limitations — frontend developer must not fake these features

The supplied source currently has only the endpoints in section 4. These features need backend implementation before the frontend can connect to them:

| Feature requested in CRM | Backend work required |
|---|---|
| Domain list/add/edit/verify/suspend/archive | Domain CRUD, DNS lookup/verification and lifecycle APIs |
| List/update/disable/archive mailboxes | Mailbox read/update/archive APIs |
| Unified inbox across all mailboxes | Cross-mailbox query with pagination and mailbox/domain filters |
| Domain-wise inbox | Domain-scoped message listing API |
| Sent list | Message listing endpoint for sent folder |
| Drafts | Draft storage and CRUD APIs (not present) |
| Archive folder | Add archive folder semantics to DB/API (not currently accepted by PATCH) |
| Reply/forward UI | Frontend can compose using `/send` and thread headers; verify recipient/thread logic and add dedicated server support if needed |
| Retention policy | Retention settings table, worker, settings APIs and tests |
| Protected senders | Sender-exemption table and enforcement in all deletion jobs/actions |
| Admin Deleted Emails | Soft-delete fields/state, admin listing/detail/restore APIs |
| Data cleanup | Preview/execute APIs with scoped operations and safeguards |
| Permanent purge | Super Admin authorization, S3 object deletion, DB cleanup and audit |
| Deletion audit | Append-only audit table and query API |
| Per-user/per-domain permissions | CRM identity integration or trusted server-to-server authorization contract |
| Delivery/bounce status | SES event publishing and event-processing endpoint/worker |

Do not build UI code that calls these missing paths and assume they are live. The backend developer must publish the final API contract and deployed endpoint list after implementation.

## 6. Retention and deletion behaviour required by product owner

These are product requirements, not currently implemented routes in the supplied source:

1. Auto-delete must be OFF by default.
2. Admin can enable it and set a retention age, e.g. 30 days, with supported custom age limits.
3. A scheduled worker checks eligible messages (e.g. hourly).
4. Matching emails move to a recoverable soft-deleted state; raw email and attachments remain stored.
5. Exact sender addresses can be protected from automatic deletion and bulk cleanup.
6. Admin and Super Admin can view deleted messages; ordinary users cannot.
7. Admin can restore an email to its original folder.
8. Permanent deletion is separate, irreversible, Super Admin-only, and requires preview plus typed confirmation.
9. Permanent purge deletes S3 raw/attachment objects and database rows safely, and writes an audit event.
10. All operations must record actor, timestamp, scope, reason, counts and result.
11. Protected senders must be excluded from retention, bulk cleanup and permanent purge while protection is active, unless product owner explicitly changes that rule.
12. Cleanup must not delete data until the backend confirms the selected scope and permission.

Recommended frontend pages once the backend endpoints are available:

- Retention Settings: enabled toggle, age days, scope, last run, next run, run-now action.
- Protected Senders: sender address, note/reason, scope, add/remove/disable.
- Deleted Emails: searchable list, original folder/date, deletion reason/date, preview and restore.
- Data Cleanup: choose all/domain/mailbox/older-than, preview count and bytes, soft-delete action.
- Permanent Purge: Super Admin only; preview affected email/attachment counts and storage; typed confirmation.
- Deletion Audit: actor, action, affected records, timestamp, reason and outcome.

## 7. Required CRM route structure

Suggested Next.js route handlers (the exact folder naming can follow the existing CRM conventions):

```text
app/api/mail/dashboard/route.ts
app/api/mail/domains/route.ts
app/api/mail/mailboxes/route.ts
app/api/mail/inbox/route.ts
app/api/mail/messages/[id]/route.ts
app/api/mail/send/route.ts
app/api/mail/retention/route.ts
app/api/mail/protected-senders/route.ts
app/api/mail/deleted/route.ts
app/api/mail/cleanup/preview/route.ts
app/api/mail/cleanup/execute/route.ts
app/api/mail/audit/route.ts
```

The CRM route handler authenticates the CRM session, checks permissions, calls the mail API with the server token, and returns only the permitted response to the browser.

## 8. UI states and implementation quality

Every page must implement:

- Loading state / skeleton.
- Empty state.
- Error state with retry.
- Permission denied state.
- Pagination or cursor loading for large datasets.
- Confirmation modal for destructive actions.
- Success/failure feedback only after the backend responds.
- Responsive desktop/tablet/mobile layout.

Do not use permanent mock data in production. Mock data is acceptable only in a clearly separated development storybook/demo state.

## 9. Acceptance tests

Before sign-off, demonstrate:

1. Send an email from an active mailbox and receive the API `queued` response.
2. Receive a test email and display it in the correct mailbox.
3. Open message and download an attachment using its short-lived URL.
4. Search and paginate mailbox messages.
5. Mark read/unread and move to supported folders.
6. Confirm an unauthorized CRM user cannot access admin screens or admin APIs.
7. Once retention APIs are implemented: enable 30-day retention, protect a sender, run a test cleanup, verify protected sender is excluded, restore a deleted email, and test Super Admin purge in staging.
8. Confirm no browser bundle or network request exposes `MAIL_API_TOKEN`.

## 10. Handoff sign-off

Backend owner must provide the deployed base URL, token through a secure channel, endpoint availability matrix, and test mailbox credentials. Frontend developer must return the list of endpoints consumed and any missing API contract. The frontend must not invent or silently assume endpoints.
