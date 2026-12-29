# Mail Desk – CRM mail UI preview

Standalone Next.js frontend preview for the separately hosted mail server. The UI uses demo data and local state; it is a product/UX reference, not a fully connected production mail client.

## Run

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000.

## Updated mail navigation and workflow

- Domain-first filtering: choose **All domains** or a specific domain.
- Mailbox filtering: choose **All email accounts** or a mailbox belonging to the selected domain.
- Inbox, Sent and Spam are separate folders/views.
- Message preview shows the receiving mailbox and recipient/CC information.
- Reply and Reply All automatically select the mailbox that received the message as the From address.
- Forward opens a prefilled forwarded-message draft.
- New Compose lets the user choose any configured From mailbox, with To, CC, BCC, subject, body and attachment UI.
- Domain overview shows the mailbox count and mailbox addresses under each domain.

## Important backend status

The mail-server source now includes the additional APIs and migration described in the parent folder's `CRM-MAILSERVER-IMPLEMENTATION-REPORT.md`: domain onboarding and DNS checks, mailbox listing/counts, unified inbox, reply/reply-all/forward, retention, protected senders, deleted-mail restore, cleanup/purge, audit, readiness checks, inbound/outbound tests and SES SNS delivery-event processing.

This standalone UI is still a demo-data preview and is not wired to a real CRM login/session. Do not expose the Mail API token or identity-signing secret to browser code. Integrate the supplied `examples/crm-mail-api-client.ts` in the CRM server layer after checking the logged-in CRM user's role and mailbox permissions. For domain onboarding, install the restricted DKIM helper and configure the actual SES Easy DKIM CNAME records; those values are account-specific and are not fabricated by this preview.
