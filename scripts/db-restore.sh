#!/usr/bin/env sh
set -eu
: "${DATABASE_URL:?請先設定 DATABASE_URL}"
BACKUP_FILE="${1:?用法：CONFIRM_RESTORE=YES DATABASE_URL=... ./scripts/db-restore.sh backup.dump}"
[ -f "$BACKUP_FILE" ] || { echo '找不到備份檔。' >&2; exit 1; }
[ "${CONFIRM_RESTORE:-}" = 'YES' ] || { echo '還原會覆蓋資料庫物件；確認後設定 CONFIRM_RESTORE=YES。' >&2; exit 1; }
command -v pg_restore >/dev/null 2>&1 || { echo '找不到 pg_restore，請安裝 PostgreSQL client。' >&2; exit 1; }
pg_restore --list "$BACKUP_FILE" >/dev/null
pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error --dbname="$DATABASE_URL" "$BACKUP_FILE"
echo '資料庫還原完成。請立即執行資料核對與登入／訂單冒煙測試。'
