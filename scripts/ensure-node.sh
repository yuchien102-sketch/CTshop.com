#!/usr/bin/env bash
# Node.js 不存在或低於 20.9 時，安裝官方 22 版（含 SHA256 檢查）
set -euo pipefail
ok() { command -v node >/dev/null && command -v npm >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>20||(a===20&&b>=9)?0:1)'; }
if ok; then node -v; exit 0; fi
case "$(uname -m)" in aarch64|arm64) ARCH=arm64;; x86_64) ARCH=x64;; *) echo "不支援的處理器：$(uname -m)"; exit 1;; esac
BASE=https://nodejs.org/dist/latest-v22.x
TMP="$(mktemp -d)"; cd "$TMP"
curl -fsSLO "$BASE/SHASUMS256.txt"
FILE="$(awk -v s="linux-$ARCH.tar.xz" 'index($2,s){print $2}' SHASUMS256.txt)"
curl -fsSLO "$BASE/$FILE"
grep " $FILE\$" SHASUMS256.txt | sha256sum -c -
tar -xJf "$FILE" -C /usr/local --strip-components=1
hash -r; ok || { echo "Node.js 安裝失敗"; exit 1; }
node -v
