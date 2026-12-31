#!/usr/bin/env sh
set -eu
: "${DATABASE_URL:?請先設定 DATABASE_URL}"
command -v pg_dump >/dev/null 2>&1 || { echo '找不到 pg_dump，請安裝 PostgreSQL client。' >&2; exit 1; }
BACKUP_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/delta-mall-$STAMP.dump"
umask 077
pg_dump --format=custom --no-owner --no-privileges --file="$OUT" "$DATABASE_URL"
pg_restore --list "$OUT" >/dev/null
echo "備份完成：$OUT"
