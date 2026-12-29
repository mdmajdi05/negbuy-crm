# Backup & Rollback Procedures (`mail.negbuy.tech` + CRM)

Always take backups **before** applying migrations, upgrading `mail-server/`, modifying Postfix/Rspamd configs, or changing DNS MX records.

## 1. Pre-Deployment Backups (`mail.negbuy.tech`)

### PostgreSQL Backup
```bash
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
pg_dump -Fc "$DATABASE_URL" -f "/var/backups/mailserver-${TIMESTAMP}.dump"
ls -lh "/var/backups/mailserver-${TIMESTAMP}.dump"
```

### S3 Object Storage Protection
- Enable **S3 Bucket Versioning** before turning on retention or purge.
- Never run `POST /v1/purge/execute` unless you have verified the preview count and confirmed backups (permanent purge deletes S3 objects and PostgreSQL rows irreversibly).

### DKIM Keys & Config Backup
```bash
sudo tar -czf "/var/backups/mail-configs-${TIMESTAMP}.tar.gz" \
  /var/lib/rspamd/dkim \
  /etc/postfix \
  /etc/rspamd/local.d \
  /etc/nginx/sites-available/mail.negbuy.tech \
  /etc/systemd/system/mail-api.service \
  /srv/mail-server/.env
sudo chmod 0600 "/var/backups/mail-configs-${TIMESTAMP}.tar.gz"
```

## 2. Mail Server Rollback

### Application Rollback
```bash
# Restore previous release directory (keep .env intact), rebuild if needed, restart
sudo systemctl stop mail-api
# Swap /srv/mail-server to previous release snapshot
sudo systemctl start mail-api
curl -fsS http://127.0.0.1:3000/healthz
```

### Database Rollback
```bash
sudo systemctl stop mail-api
pg_restore --clean --if-exists -d "$DATABASE_URL" "/var/backups/mailserver-<TIMESTAMP>.dump"
sudo systemctl start mail-api
```

### Emergency Retention Kill Switch
If auto-deletion ever behaves unexpectedly:
1. Set `RETENTION_WORKER_ENABLED=false` in `mail-server/.env` and run `sudo systemctl restart mail-api`.
2. In CRM → `/crm/mail/retention`, turn the retention policy toggle **OFF**.
3. Soft-deleted messages can be restored from **Deleted Emails → Restore**.

## 3. CRM Rollback (Does Not Touch Existing CRM Email/CMS/Teams)

The existing CRM operates independently even if `mail.negbuy.tech` is down (only `/api/v1/mail/*` returns `502`/`503`). To fully remove the new Mail Server integration:
1. Revert edited files:
   - `backend/src/config/env.ts`
   - `backend/src/app.ts`
   - `backend/src/routes/index.ts`
   - `frontend/src/store/baseApi.ts`
   - `frontend/src/lib/modules.ts`
   - `frontend/src/components/layout/Sidebar.tsx`
2. Remove added files:
   - `backend/src/services/mailServerClient.ts`
   - `backend/src/controller/crm/mailServer.controller.ts`
   - `backend/src/routes/crm/mailServer.routes.ts`
   - `frontend/src/features/mail/`
   - `frontend/src/app/(protected)/crm/mail/`
3. Restart CRM backend and rebuild frontend.

## 4. DNS / MX Rollback
- Record the previous `MX` and `TXT` (SPF) records **before** making any DNS changes.
- Lower TTL (e.g., `300s`) 24 hours before switching MX.
- To roll back inbound mail, restore the previous `MX` records and keep forwarding enabled until propagation completes.
