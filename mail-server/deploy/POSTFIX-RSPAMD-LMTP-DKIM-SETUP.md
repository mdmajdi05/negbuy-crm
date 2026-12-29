# Postfix, Rspamd, LMTP & DKIM Setup (`mail.negbuy.tech`)

This guide configures the Linux mail transport layer that connects public TCP/25 inbound mail and outbound AWS SES relay to the standalone `mail-server/` Node service.

> Replace all placeholders (`<POSTGRES_PASSWORD>`, `<AWS_SES_SMTP_USER>`, `<AWS_SES_SMTP_PASS>`, `<SES_REGION>`) with real values. Never commit secrets.

---

## 1. PostgreSQL Roles & Schema Execution Order

1. Create roles (`mailapp` for Node API, `postfix_ro` read-only for Postfix):
   ```sql
   CREATE ROLE mailapp WITH LOGIN PASSWORD '<STRONG_MAILAPP_PASSWORD>';
   CREATE ROLE postfix_ro WITH LOGIN PASSWORD '<STRONG_POSTFIX_RO_PASSWORD>';
   ```
2. Run **in exact order**:
   ```bash
   # Step 1: Base schema (creates domains, mailboxes, messages, attachments, pgcrypto, citext, GRANT to postfix_ro)
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f schema.sql

   # Step 2: CRM mail features migration (adds status/retention/DNS/audit/test/delivery tables + GRANT to mailapp)
   npm run migrate
   ```
3. Verify permissions:
   ```sql
   SELECT table_name, grantee, privilege_type
   FROM information_schema.role_table_grants
   WHERE grantee IN ('mailapp', 'postfix_ro')
   ORDER BY table_name, grantee;
   ```

---

## 2. Postfix Configuration

### PostgreSQL Lookup Maps (`/etc/postfix/pgsql/`)
Create `/etc/postfix/pgsql/virtual_domains.cf` (chmod `0640`, owner `root:postfix`):
```ini
user = postfix_ro
password = <STRONG_POSTFIX_RO_PASSWORD>
hosts = 127.0.0.1
dbname = mailserver
query = SELECT 1 FROM domains WHERE domain = '%s' AND active = true AND status = 'active'
```

Create `/etc/postfix/pgsql/virtual_mailboxes.cf` (chmod `0640`, owner `root:postfix`):
```ini
user = postfix_ro
password = <STRONG_POSTFIX_RO_PASSWORD>
hosts = 127.0.0.1
dbname = mailserver
query = SELECT 1 FROM mailboxes b JOIN domains d ON d.id = b.domain_id WHERE b.address = '%s' AND b.active = true AND d.active = true AND d.status = 'active'
```

### Core `main.cf` Settings (`/etc/postfix/main.cf`)
```ini
myhostname = mail.negbuy.tech
mydestination = localhost
inet_interfaces = all
inet_protocols = ipv4

# Inbound TLS
smtpd_tls_cert_file = /etc/letsencrypt/live/mail.negbuy.tech/fullchain.pem
smtpd_tls_key_file = /etc/letsencrypt/live/mail.negbuy.tech/privkey.pem
smtpd_tls_security_level = may
smtpd_tls_protocols = !SSLv2, !SSLv3, !TLSv1, !TLSv1.1

# Outbound relay to AWS SES (verify SES region!)
relayhost = [email-smtp.<SES_REGION>.amazonaws.com]:587
smtp_sasl_auth_enable = yes
smtp_sasl_security_options = noanonymous
smtp_sasl_password_maps = hash:/etc/postfix/sasl_passwd
smtp_use_tls = yes
smtp_tls_security_level = encrypt
smtp_tls_CAfile = /etc/ssl/certs/ca-certificates.crt

# Virtual domains & mailboxes delivered to Node LMTP server
virtual_mailbox_domains = pgsql:/etc/postfix/pgsql/virtual_domains.cf
virtual_mailbox_maps = pgsql:/etc/postfix/pgsql/virtual_mailboxes.cf
virtual_transport = lmtp:inet:127.0.0.1:2424

# Message size limit (matches MAX_MESSAGE_MB=25)
message_size_limit = 26214400

# Rspamd milter (inbound spam scanning & outbound DKIM signing)
milter_default_action = accept
smtpd_milters = inet:127.0.0.1:11332
non_smtpd_milters = inet:127.0.0.1:11332
milter_protocol = 6
milter_mail_macros = i {mail_addr} {client_addr} {client_name} {auth_authen}
```

Create `/etc/postfix/sasl_passwd` (chmod `0600`):
```text
[email-smtp.<SES_REGION>.amazonaws.com]:587 <AWS_SES_SMTP_USER>:<AWS_SES_SMTP_PASS>
```
Then run:
```bash
sudo postmap /etc/postfix/sasl_passwd
sudo chmod 0600 /etc/postfix/sasl_passwd /etc/postfix/sasl_passwd.db
sudo postfix check && sudo systemctl reload postfix
```

> **Important:** Make sure Postfix does **not** strip the custom `X-CRM-Message-ID` header added by `outbound.ts`; AWS SES SNS event correlation depends on it.

---

## 3. Rspamd & Spam Header Setup

1. Ensure Rspamd proxy worker listens in milter mode on `127.0.0.1:11332` (`/etc/rspamd/local.d/worker-proxy.inc`):
   ```conf
   milter = yes;
   timeout = 120s;
   upstream "local" {
     default = yes;
     self_scan = yes;
   }
   ```
2. Ensure Rspamd adds `X-Spam-Status: Yes` for spam messages (`/etc/rspamd/local.d/milter_headers.conf`), because `inbound.ts` checks `/^yes/i.test(headers.get("x-spam-status"))`:
   ```conf
   use = ["x-spam-status", "authentication-results"];
   extended_spam_headers = true;
   ```
3. Configure DKIM signing (`/etc/rspamd/local.d/dkim_signing.conf`):
   ```conf
   allow_hdrfrom_mismatch = false;
   allow_username_mismatch = false;
   selector = "mail";
   path = "/var/lib/rspamd/dkim/$domain.$selector.key";
   ```
4. Test & reload:
   ```bash
   sudo rspamadm configtest
   sudo systemctl reload rspamd
   ```

---

## 4. Restricted Root-Owned DKIM Helper

Never add `mailappsvc` to the `_rspamd` group (it could read private DKIM keys!).
Run:
```bash
sudo ./scripts/install-domain-provisioner.sh mailappsvc
sudo visudo -cf /etc/sudoers.d/mail-domain-provisioner
```
Then set in `mail-server/.env`:
```env
DOMAIN_PROVISIONER=/usr/local/bin/provision-mail-domain-sudo
RSPAMD_DKIM_DIR=/var/lib/rspamd/dkim
```

---

## 5. Firewall / Ports Checklist
- **TCP 25 (Inbound):** Open to `0.0.0.0/0` (for external mail servers delivering into Postfix)
- **TCP 443 (HTTPS):** Open for `https://mail.negbuy.tech` (Nginx reverse proxy; restrict `/v1/*` to CRM server IP in Nginx while leaving `/v1/webhooks/ses-sns` reachable by Amazon SNS)
- **TCP 2424 (LMTP), 3000 (Node API), 5432 (PostgreSQL), 11332 (Rspamd):** Keep bound to `127.0.0.1` only — never expose publicly.
- **PTR / Reverse DNS:** Configure VPS IPv4 PTR record to resolve to `mail.negbuy.tech`.
