#!/usr/bin/env bash
# DELTA SUPPLY one-shot deploy for a fresh Ubuntu 22.04/24.04 VPS.
# Usage (as root, inside the project folder):
#   ./deploy.sh                       # no domain: uses free sslip.io hostnames from this server's IP
#   ./deploy.sh example.com           # your own domain: needs A records for shop.example.com and api.example.com
#   ADMIN_EMAIL=me@mail.com ./deploy.sh
# Safe to re-run: existing secrets in .env.production are kept.
set -euo pipefail
cd "$(dirname "$0")"
[ "$(id -u)" -eq 0 ] || { echo "請用 root 執行（sudo -i 後再執行）"; exit 1; }

DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then
  IP="$(curl -4 -fsS https://api.ipify.org || curl -4 -fsS https://ifconfig.me)"
  BASE="$(echo "$IP" | tr '.' '-').sslip.io"
else
  BASE="$DOMAIN"
fi
WEB_HOST="shop.$BASE"
API_HOST="api.$BASE"
echo ">> 前台: https://$WEB_HOST   API: https://$API_HOST"

echo ">> 安裝 Docker / Caddy / 防火牆"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates openssl ufw debian-keyring debian-archive-keyring apt-transport-https gpg
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi
ufw allow 22/tcp >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
# Oracle Cloud Ubuntu images ship iptables rules that reject everything except SSH; open 80/443 there too.
if command -v iptables >/dev/null; then
  for port in 80 443; do
    iptables -C INPUT -p tcp --dport $port -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport $port -j ACCEPT
  done
  if [ -d /etc/iptables ]; then
    apt-get install -y iptables-persistent >/dev/null 2>&1 || true
    iptables-save > /etc/iptables/rules.v4 2>/dev/null || true
  fi
fi

ENVF=.env.production
if [ ! -f "$ENVF" ]; then
  echo ">> 產生 $ENVF（隨機密鑰）"
  PGPASS="$(openssl rand -hex 24)"
  ADMIN_EMAIL="${ADMIN_EMAIL:-admin@$BASE}"
  ADMIN_PASSWORD="${ADMIN_PASSWORD:-$(openssl rand -base64 24 | tr -d '/+=\n' | cut -c1-20)}"
  umask 077
  cat > "$ENVF" <<ENV
NODE_ENV=production
APP_MODE=simulation
POSTGRES_USER=delta
POSTGRES_PASSWORD=$PGPASS
POSTGRES_DB=delta_mall
DATABASE_URL=postgresql://delta:$PGPASS@postgres:5432/delta_mall?schema=public
JWT_SECRET=$(openssl rand -hex 32)
DELIVERY_SECRET=$(openssl rand -hex 32)
CORS_ORIGIN=https://$WEB_HOST
NEXT_PUBLIC_API_URL=https://$API_HOST/api
TRUST_PROXY=true
ADMIN_EMAIL=$ADMIN_EMAIL
ADMIN_PASSWORD=$ADMIN_PASSWORD
# Optional Gmail SMTP (Google App Password). Fill all five or leave all empty.
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASS=
MAIL_FROM=
ENV
  umask 022
else
  echo ">> 沿用既有 $ENVF"
  # keep URLs in sync if the host changed
  sed -i "s#^CORS_ORIGIN=.*#CORS_ORIGIN=https://$WEB_HOST#; s#^NEXT_PUBLIC_API_URL=.*#NEXT_PUBLIC_API_URL=https://$API_HOST/api#" "$ENVF"
fi
set -a; . "./$ENVF"; set +a

echo ">> 設定 HTTPS 反向代理"
cat > /etc/caddy/Caddyfile <<CADDY
$WEB_HOST {
  reverse_proxy 127.0.0.1:3000
}
$API_HOST {
  reverse_proxy 127.0.0.1:4000
}
CADDY
systemctl enable --now caddy
systemctl reload caddy || systemctl restart caddy

DC="docker compose --env-file $ENVF -f compose.production.yml"
echo ">> 建置映像（第一次約 5–10 分鐘）"
$DC build
echo ">> 啟動資料庫並套用 migration"
$DC up -d postgres redis
for i in $(seq 1 40); do
  [ "$($DC ps --format '{{.Health}}' postgres 2>/dev/null)" = "healthy" ] && break; sleep 3
done
$DC run --rm --no-deps api npx prisma migrate deploy
echo ">> 建立測試商品與管理員"
$DC run --rm --no-deps -e ADMIN_EMAIL -e ADMIN_PASSWORD api node prisma/seed.cjs
echo ">> 啟動全部服務"
$DC up -d

echo ">> 等待 API 就緒"
for i in $(seq 1 40); do
  curl -fsS http://127.0.0.1:4000/api/health/ready >/dev/null 2>&1 && break; sleep 3
done
curl -fsS http://127.0.0.1:4000/api/health/ready && echo

cat <<DONE

================ 部署完成 ================
前台：https://$WEB_HOST
後台：https://$WEB_HOST/admin
管理員帳號：$ADMIN_EMAIL
管理員密碼：$ADMIN_PASSWORD
（以上也存在 $(pwd)/$ENVF，請妥善保管，勿外流）
目前為模擬模式，請勿對外收款。
查看日誌：$DC logs -f
==========================================
DONE
