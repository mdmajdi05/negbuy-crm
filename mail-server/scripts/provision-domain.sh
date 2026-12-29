#!/usr/bin/env bash
# Install as a root-owned helper and expose via a narrowly scoped sudoers rule.
# Usage: provision-mail-domain DOMAIN SELECTOR
set -euo pipefail
DOMAIN="${1:?domain required}"
SELECTOR="${2:-mail}"
[[ "$DOMAIN" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] || { echo "invalid domain" >&2; exit 2; }
[[ "$SELECTOR" =~ ^[A-Za-z0-9_-]{1,63}$ ]] || { echo "invalid selector" >&2; exit 2; }
KEYDIR=/var/lib/rspamd/dkim
KEY="$KEYDIR/$DOMAIN.$SELECTOR.key"
DNS="$KEYDIR/$DOMAIN.$SELECTOR.dns.txt"
install -d -o _rspamd -g _rspamd -m 0750 "$KEYDIR"
if [[ ! -f "$KEY" ]]; then
  rspamadm dkim_keygen -s "$SELECTOR" -d "$DOMAIN" -b 2048 -k "$KEY" > "$DNS"
  chown _rspamd:_rspamd "$KEY" "$DNS"
  chmod 0640 "$KEY"
  chmod 0644 "$DNS"
fi
systemctl reload rspamd
cat "$DNS"
