#!/bin/bash
set -e

psql -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  --set=app_password="$MAIL_DB_PASSWORD" \
  --set=postfix_password="$POSTFIX_DB_PASSWORD" <<'SQL'
CREATE ROLE mailapp LOGIN PASSWORD :'app_password';
CREATE ROLE postfix_ro LOGIN PASSWORD :'postfix_password';
ALTER DATABASE mailserver OWNER TO mailapp;
SQL

export PGPASSWORD="$MAIL_DB_PASSWORD"

psql -v ON_ERROR_STOP=1 \
  -h 127.0.0.1 \
  -U mailapp \
  -d mailserver \
  -f /docker-entrypoint-initdb.d/10-schema.sql

psql -v ON_ERROR_STOP=1 \
  -h 127.0.0.1 \
  -U mailapp \
  -d mailserver \
  -f /docker-entrypoint-initdb.d/20-migration.sql

unset PGPASSWORD
