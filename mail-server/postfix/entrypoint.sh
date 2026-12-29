#!/bin/sh
set -eu

: "${POSTFIX_DB_PASSWORD:?POSTFIX_DB_PASSWORD missing}"

mkdir -p /etc/postfix/pgsql

cat > /etc/postfix/pgsql/virtual_domains.cf <<EOM
user = postfix_ro
password = ${POSTFIX_DB_PASSWORD}
hosts = mail-postgres:5432
dbname = mailserver
query = SELECT 1 FROM domains WHERE domain = '%s' AND active = true AND status = 'active'
EOM

cat > /etc/postfix/pgsql/virtual_mailboxes.cf <<EOM
user = postfix_ro
password = ${POSTFIX_DB_PASSWORD}
hosts = mail-postgres:5432
dbname = mailserver
query = SELECT 1 FROM mailboxes b JOIN domains d ON d.id = b.domain_id WHERE b.address = '%s' AND b.active = true AND d.active = true AND d.status = 'active'
EOM

chmod 640 /etc/postfix/pgsql/*.cf
chown root:postfix /etc/postfix/pgsql/*.cf

postconf -e 'myhostname = mail.negbuy.tech'
postconf -e 'mydestination = localhost'
postconf -e 'inet_interfaces = all'
postconf -e 'inet_protocols = ipv4'
postconf -e 'mynetworks = 127.0.0.0/8'
postconf -e 'smtpd_relay_restrictions = permit_mynetworks, reject_unauth_destination'
postconf -e 'smtpd_recipient_restrictions = reject_non_fqdn_recipient, reject_unknown_recipient_domain, reject_unauth_destination'
postconf -e 'virtual_mailbox_domains = pgsql:/etc/postfix/pgsql/virtual_domains.cf'
postconf -e 'virtual_mailbox_maps = pgsql:/etc/postfix/pgsql/virtual_mailboxes.cf'
postconf -e 'virtual_transport = lmtp:inet:negbuy-mail-api:2424'
postconf -e 'message_size_limit = 26214400'
postconf -e 'smtpd_tls_cert_file = /etc/letsencrypt/live/mail.negbuy.tech/fullchain.pem'
postconf -e 'smtpd_tls_key_file = /etc/letsencrypt/live/mail.negbuy.tech/privkey.pem'
postconf -e 'smtpd_tls_security_level = may'
postconf -e 'smtpd_tls_auth_only = yes'
postconf -e 'smtpd_tls_protocols = !SSLv2, !SSLv3, !TLSv1, !TLSv1.1'
postconf -e 'smtpd_milters = inet:mail-rspamd:11332'
postconf -e 'non_smtpd_milters = inet:mail-rspamd:11332'
postconf -e 'milter_default_action = accept'
postconf -e 'milter_protocol = 6'

mkdir -p /var/spool/postfix/etc
cp /etc/resolv.conf /var/spool/postfix/etc/resolv.conf
chmod 644 /var/spool/postfix/etc/resolv.conf

postfix check
exec postfix start-fg
