#!/data/data/com.termux/files/usr/bin/bash
# 安卓雲手機（Termux）用。用法：bash cloud-phone.sh install | start | stop | url | backup | restore 備份.sql
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
PGDATA="$HOME/pgdata"
ENVF="$DIR/.env"
ubuntu() { proot-distro login ubuntu --bind "$DIR:/root/shop" -- bash -c "cd /root/shop && $1"; }
pg_start() { pg_ctl -D "$PGDATA" status >/dev/null 2>&1 || pg_ctl -D "$PGDATA" -l "$HOME/postgres.log" -o "-c listen_addresses=127.0.0.1" start; }

case "${1:-}" in
install)
  case "$DIR" in /sdcard*|/storage*) echo "請把資料夾放在 Termux 家目錄（~/），不要放 /sdcard"; exit 1;; esac
  pkg update -y
  pkg install -y proot-distro postgresql cloudflared openssl-tool
  [ -d "$PGDATA" ] || initdb -D "$PGDATA"
  pg_start; sleep 3
  if [ ! -f "$ENVF" ]; then
    read -r -p "管理員 Email：" ADMIN_EMAIL
    read -r -p "管理員密碼（至少 14 字）：" ADMIN_PASSWORD
    [ "${#ADMIN_PASSWORD}" -ge 14 ] || { echo "密碼太短"; exit 1; }
    case "$ADMIN_PASSWORD$ADMIN_EMAIL" in *"'"*) echo "請不要使用單引號"; exit 1;; esac
    DBPASS="$(openssl rand -hex 16)"
    psql -d postgres -c "CREATE ROLE shop LOGIN PASSWORD '$DBPASS'"
    createdb -O shop shop
    (umask 077; cat > "$ENVF" <<ENV
NODE_ENV=production
APP_MODE=simulation
PORT=4000
DATABASE_URL=postgresql://shop:$DBPASS@127.0.0.1:5432/shop
JWT_SECRET=$(openssl rand -hex 32)
DELIVERY_SECRET=$(openssl rand -hex 32)
CORS_ORIGIN=http://localhost:3000
TRUST_PROXY=true
NEXT_PUBLIC_API_URL=/api
API_INTERNAL_URL=http://127.0.0.1:4000/api
API_PROXY=1
ADMIN_EMAIL='$ADMIN_EMAIL'
ADMIN_PASSWORD='$ADMIN_PASSWORD'
ENV
    )
  fi
  proot-distro list 2>/dev/null | grep -q "ubuntu.*installed" || proot-distro install ubuntu || true
  ubuntu "apt-get update && apt-get install -y openssl curl ca-certificates xz-utils && bash scripts/ensure-node.sh"
  # NODE_ENV=production 會略過開發套件，安裝與建置時要先拿掉
  ubuntu "set -a; . ./.env; set +a; NODE_ENV=development npm install && npx prisma generate && npx prisma migrate deploy && node prisma/seed.cjs && npm run build -w @delta/api && npm run build -w @delta/web"
  echo "安裝完成。執行：bash cloud-phone.sh start"
  ;;
start)
  termux-wake-lock || true
  pg_start
  echo "網站啟動中。這個視窗不要關；另開一個視窗執行：bash cloud-phone.sh url"
  # 每 6 小時自動備份，只留最新 28 份
  ( while true; do
      bash "$DIR/cloud-phone.sh" backup >/dev/null 2>>"$HOME/backup.log" || echo "$(date) 備份失敗" >>"$HOME/backup.log"
      ls -1t "$HOME"/backup/shop-*.sql 2>/dev/null | tail -n +29 | while read -r f; do rm -f "$f" "${f%.sql}.env"; done
      sleep 21600
    done ) &
  BK=$!; trap 'kill $BK 2>/dev/null || true' EXIT
  # 後端或前端當掉時 5 秒後自動重開
  ubuntu "set -a; . ./.env; set +a; export TRUST_CF=true; (while true; do node apps/api/dist/main.js; sleep 5; done) & (while true; do PORT=3000 npm run start -w @delta/web; sleep 5; done) & wait"
  ;;
url)
  echo "下面出現的 https://xxxx.trycloudflare.com 就是網站網址（每次重開會換）"
  cloudflared tunnel --url http://localhost:3000
  ;;
stop)
  # 先停掉自動重開的外層，否則服務會被重新拉起來
  pkill -f "cloud-phone.sh start" || true
  pkill -f "while true; do" || true
  pkill -f "apps/api/dist/main.js" || true
  pkill -f "next-server" || true
  pkill cloudflared || true
  pg_ctl -D "$PGDATA" stop || true
  termux-wake-unlock || true
  ;;
backup)
  pg_start; umask 077; mkdir -p "$HOME/backup"
  OUT="$HOME/backup/shop-$(date +%F-%H%M%S)"
  pg_dump -d shop > "$OUT.tmp" || { rm -f "$OUT.tmp"; echo "備份失敗"; exit 1; }
  mv "$OUT.tmp" "$OUT.sql"; cp "$ENVF" "$OUT.env"
  echo "已備份到 $OUT.sql 與 $OUT.env（兩個都要下載保存）"
  ;;
restore)
  SQL="${2:-}"; [ -f "$SQL" ] || { echo "用法：bash cloud-phone.sh restore 備份檔.sql"; exit 1; }
  echo "會用備份覆蓋目前資料。請先執行 stop。確定請輸入 yes"
  read -r OK; [ "$OK" = yes ] || { echo "已取消"; exit 1; }
  pg_start
  # 先匯入暫存資料庫，成功才換掉正式的；舊資料改名保留
  dropdb --if-exists shop_new; createdb -O shop shop_new
  psql -q -v ON_ERROR_STOP=1 -d shop_new -f "$SQL" >/dev/null || { echo "匯入失敗，原資料沒有變動"; exit 1; }
  psql -q -d postgres -c "ALTER DATABASE shop RENAME TO shop_old_$(date +%Y%m%d%H%M%S)" -c "ALTER DATABASE shop_new RENAME TO shop"
  echo "還原完成。.env 請一併換回同一份備份的 .env（密鑰不同會解不開客人資料）。";;
*) echo "用法：bash cloud-phone.sh install | start | stop | url | backup | restore";;
esac
