#!/usr/bin/env bash
set -euo pipefail
SERVICE_USER="${1:?Usage: install-domain-provisioner.sh MAIL_API_LINUX_USER}"
[[ "$SERVICE_USER" =~ ^[a-z_][a-z0-9_-]*[$]?$ ]] || { echo "invalid Linux service username" >&2; exit 2; }
id "$SERVICE_USER" >/dev/null 2>&1 || { echo "service user does not exist" >&2; exit 2; }
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

install -o root -g root -m 0750 "$SCRIPT_DIR/provision-domain.sh" /usr/local/sbin/provision-mail-domain
cat >/usr/local/bin/provision-mail-domain-sudo <<'EOF'
#!/bin/sh
exec sudo -n /usr/local/sbin/provision-mail-domain "$@"
EOF
chown root:root /usr/local/bin/provision-mail-domain-sudo
chmod 0755 /usr/local/bin/provision-mail-domain-sudo

cat >"/etc/sudoers.d/mail-domain-provisioner" <<EOF
${SERVICE_USER} ALL=(root) NOPASSWD: /usr/local/sbin/provision-mail-domain *
EOF
chmod 0440 /etc/sudoers.d/mail-domain-provisioner
visudo -cf /etc/sudoers.d/mail-domain-provisioner
printf 'Installed restricted domain provisioner for service user %s\n' "$SERVICE_USER"
printf 'Set DOMAIN_PROVISIONER=/usr/local/bin/provision-mail-domain-sudo\n'
