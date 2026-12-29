# Mail Server + CRM Integration — Testing Report

**Date:** 2026-12-28  
**Overall Status:** Code Complete & Locally Verified — **NOT Production-Ready Until Live Infrastructure & External Email Tests Pass**

---

## 1. Automated Build, Typecheck & Security Test Results (Fresh Re-Run)

| Check / Command | Status | Exact Result |
|---|---|---|
| `mail-server`: `npm run build` (`tsc -p tsconfig.json`) | **PASS** | Exit code `0` (zero errors) |
| `backend`: `npm --prefix backend run typecheck` (`tsc --noEmit`) | **PASS** | Exit code `0` (zero errors) |
| `frontend`: `npm --prefix frontend run typecheck` (`tsc --noEmit`) | **PASS** | Exit code `0` (zero errors) |
| `frontend`: `npm --prefix frontend run test` (`vitest run`) | **PASS** | 5/5 test files, 12/12 tests passed (`format`, `permissions`, `modules`, `Table`, `mailApi`) |
| Forwarded HTML escaping & sanitization (`escapeHtml`, `sanitizeEmailHtml`) | **PASS** | `<script>`, `<iframe>`, `onerror`, `javascript:` stripped; safe tags & `https://` links preserved |
| MX record priority & hostname normalization (`compareMxRecord`) | **PASS** | All 5 cases passed (`"10 mail.negbuy.tech."`, host + separate priority, uppercase/trailing dots, mismatch rejection) |
| Pre-pagination mailbox filter parser (`parseMailboxList`) | **PASS** | Trims, lowercases, dedupes, rejects invalid emails |
| SQL migration `GRANT` check (`migrations/001_crm_mail_features.sql`) | **PASS** | Verified conditional `GRANT SELECT, INSERT, UPDATE, DELETE` on all 6 new tables + `USAGE, SELECT` on both sequences to `mailapp` |
| Mail Server global HMAC enforcement (compiled `dist/api.js` against 16 routes) | **PASS** | Bearer-only = `403`, expired HMAC = `403`, tampered HMAC = `403`, missing Bearer = `401`, `member` on `DELETE DNS` = `403`, `admin` on `purge` = `403`, invalid `mailboxes` query = `400`, `/healthz` = `200` |
| CRM Express scoped body limit & route isolation (`createApp()`) | **PASS** | `health:200`, `POST /api/v1/mail/send` (12MB) → `401` (40MB parser accepted), `POST /api/v1/crm/emails` (12MB) → `413` (strict 10MB preserved), `/crm/dashboard` → `401`, `/cms/websites` → `401`, `/mail/domains` → `401` |
| Frontend secret & mock-data scan | **PASS** | `0` mock/demo records, `0` references to `process.env.MAIL_*`, `API_TOKEN`, or `CRM_IDENTITY_SECRET` |

---

## 2. Not Yet Tested (Requires Live Infrastructure)

The following **have NOT been run** in this local workspace and **MUST pass** on `mail.negbuy.tech` + AWS before marking any domain production-ready:

1. PostgreSQL execution of `schema.sql` and `migrations/001_crm_mail_features.sql` (including live `mailapp` / `postfix_ro` role grants)
2. S3 object storage write/read/delete probe & presigned download URLs
3. Postfix inbound TCP/25 delivery, LMTP handoff (`127.0.0.1:2424`), and AWS SES outbound SMTP relay
4. Rspamd milter (`127.0.0.1:11332`), `X-Spam-Status: Yes` spam routing, and root-owned DKIM keygen helper (`scripts/install-domain-provisioner.sh`)
5. Live public DNS verification (`A`, `MX`, merged single `SPF`, `Rspamd DKIM`, `DMARC`, and 3 exact AWS SES Easy DKIM `CNAME` records)
6. Live AWS SES SNS webhook (`/v1/webhooks/ses-sns`) subscription confirmation, signature verification, and `Delivery`/`Bounce` correlation via `X-CRM-Message-ID`
7. Real external inbound email test (Gmail/Outlook → mailbox)
8. Real external outbound email test (mailbox → Gmail/Outlook + SES Delivery event)
9. Real reply-path test (`POST /api/v1/mail/test/reply` from exact receiving mailbox)
10. Real attachment send/receive/forward test & live non-admin (`TEAM_LEADER` / `MEMBER`) pagination test
