#!/bin/sh
set -eu

until mc alias set local http://mail-minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD"; do
  sleep 3
done

mc mb --ignore-existing local/negbuy-mail
echo "Mail storage bucket ready."
