# DELTA SUPPLY — 最終驗收清單

本文件把「程式已備妥」與「必須在實際環境驗證」分開。完成清單不代表已完成第三方服務簽約、憑證申請或真實金流測試。

## 1. 本機／測試機驗收（先使用假資料）

```bash
cp .env.example .env
# 編輯 .env：設定有效的 PostgreSQL DATABASE_URL、至少 32 字元隨機 JWT_SECRET
npm install
npm run check:env
npm run check:release
npm run typecheck
npx prisma validate
npx prisma generate
```

啟動 PostgreSQL 後，空白資料庫執行：

```bash
npx prisma migrate deploy
npm run db:seed
npm run build
```

啟動服務：

```bash
npm run dev
```

## 2. 必測業務流程

- [ ] 建立測試會員、登入、登出；錯誤密碼及重複註冊應被拒絕。
- [ ] 建立商品、調整價格與庫存；前台庫存顯示模式可切換「數量／有貨」。
- [ ] 購物車送單；測試庫存不足、重複送單及並行下單，不得超賣。
- [ ] 測試銀行轉帳與無卡存款的模擬流程；核對餘額抵扣、抹零規則、應付與實付明細。
- [ ] 測試充值、贈送、餘額付款、退款、取消訂單；檢查帳本與庫存不得重複入帳／回補。
- [ ] 測試優惠券、點數折抵、會員等級、推薦獎勵及評價審核。
- [ ] 測試客服工單、聊天室、訊息編輯／刪除、搜尋、已讀／輸入中／在線隱私設定。
- [ ] 測試員工細項權限、功能開關、稽核紀錄、客服費與薪資草稿／核准。
- [ ] 測試供應商採購佇列、模擬發貨及 Discord Outbox 重試；不得呼叫真實供應商或向客人發送測試訊息。
- [ ] 測試管理後台所有頁面、手機版排版與錯誤提示。

## 3. Docker 部署驗收

建立 `.env.production`，至少設定：

- `NODE_ENV=production`
- `APP_MODE=simulation`
- `POSTGRES_USER`、`POSTGRES_PASSWORD`、`POSTGRES_DB`
- `DATABASE_URL`（容器內主機名稱使用 `postgres`）
- `JWT_SECRET`（使用 `openssl rand -base64 48` 產生）
- `CORS_ORIGIN`（實際前台 HTTPS 網域）
- `NEXT_PUBLIC_API_URL`（瀏覽器可連線的 API HTTPS 網址）

執行：

```bash
docker compose --env-file .env.production -f compose.production.yml config
docker compose --env-file .env.production -f compose.production.yml build
docker compose --env-file .env.production -f compose.production.yml up -d
docker compose --env-file .env.production -f compose.production.yml exec api npx prisma migrate deploy
docker compose --env-file .env.production -f compose.production.yml exec api npx prisma generate
```

確認 Web/API 健康檢查、重新啟動後資料仍在、PostgreSQL 與 Redis 沒有對公網開放。

## 4. 備份還原演練

```bash
set -a; . ./.env.production; set +a
./scripts/db-backup.sh
CONFIRM_RESTORE=YES ./scripts/db-restore.sh ./backups/實際備份檔.dump
```

第一次還原請使用隔離測試資料庫，核對會員、訂單、付款、退款、餘額及點數帳本筆數與總額。

## 5. 真正營運前仍需外部資料／服務

- 真實金流：選定金流商、商店帳號、API/Webhook 憑證、簽章驗證及退款規則；目前保持模擬付款。
- 真實供應商：每家供應商 API 文件、測試環境、憑證、訂單／查詢／取消／交付規格；未提供前只可使用人工或模擬採購。
- Discord：現有 Bot Token、Guild／Channel／Thread 設定及可用權限；測試頻道先驗證，勿直接通知客人。
- 網域與主機：DNS、TLS 憑證、防火牆、反向代理、備份保存策略與監控。
- 資安：正式上線前做弱點掃描、權限繞過測試、Webhook 重放測試、併發與壓力測試。

## 6. 目前版本定位

這是內部測試候選版本。靜態檢查不等於端對端驗收；沒有在真實 PostgreSQL、Docker、第三方沙盒執行前，不得宣稱已通過。請勿放入真實客戶密碼、遊戲帳密、金流資料或正式交易。
