# Frontend Integration

Use `CRM-MAILSERVER-IMPLEMENTATION-REPORT.md` as the current source of truth for the implemented Mail API endpoints, database migration, server-only CRM client, actor-signature contract and remaining deployment requirements.

`frontend/` is a UI preview/reference only. The existing CRM must call its own authenticated server routes; those routes call the separate Mail Server API. Never expose `MAIL_API_TOKEN` or `MAIL_CRM_IDENTITY_SECRET` to browser code.
