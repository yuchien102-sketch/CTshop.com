# DELTA SUPPLY｜三角洲行動商城

目前交付為內部開發／模擬測試版。專案沿用既有程式，已整合商城、會員、訂單、付款審核、餘額、無卡存款、退款、供應商採購紀錄、發貨紀錄、客服工單、Discord Outbox、員工權限與薪資、營運分析、優惠券、聊天室、通知、評價、會員等級、點數及推薦碼。

> 重要：本專案不是可直接正式收款的成品。尚未連接真實金流、銀行、遊戲帳號、供應商 API、自動登入或自動發貨。Discord 需自行設定 Bot Token 與頻道 ID。請先在本機以假資料測試。

## 技術架構

- Web：Next.js 15、React 19
- API：NestJS 11
- Database：PostgreSQL 16、Prisma 6
- Cache／佇列基礎設施：Redis 7（目前尚未把所有背景任務接入 Redis）
- Runtime：Node.js 20.9+，建議 Node.js 22；npm 10+
- 專案型態：模組化單體，前後端分開部署

## 本機啟動

1. 複製 `.env.example` 為 `.env`。
2. 設定 `JWT_SECRET` 為至少 32 字元的隨機值，設定 `ADMIN_EMAIL` 及至少 14 字元的 `ADMIN_PASSWORD`。
3. 安裝依賴：
   ```bash
   npm install
   ```
4. 啟動 PostgreSQL／Redis：
   ```bash
   docker compose up -d
   ```
5. 將目前 Prisma Schema 同步至本機資料庫並產生 Client：
   ```bash
   npx prisma migrate deploy
   npm run db:generate
   ```
6. 建立測試商品與最高管理員：
   ```bash
   npm run db:seed
   ```
7. 啟動前後端：
   ```bash
   npm run dev
   ```
8. 前台 `http://localhost:3000`；API 健康檢查 `http://localhost:4000/api/health`。

目前已加入 `20261214130000_init` 初始 migration，涵蓋 36 個 Prisma models。全新空資料庫可使用 `npx prisma migrate deploy`。此 migration 已通過程式碼層級的 schema 欄位／關聯／索引覆蓋檢查，但尚未在真實 PostgreSQL 執行；正式營運前必須先在空白測試資料庫實際套用並驗證。若是過去用 `prisma db push` 建立的舊資料庫，禁止直接套用初始 migration；先備份並比對 schema，確認既有物件完全一致後才可使用 `prisma migrate resolve --applied 20261214130000_init` 標記基線。

## 主要前台路由

- `/` 商城首頁（目前展示資料仍含靜態測試商品）
- `/products/[id]` 商品介紹（目前使用靜態測試商品資料）
- `/cart` 購物車、優惠券試算、點數折抵及建立訂單
- `/login` 會員登入／註冊，可填推薦碼
- `/account` 會員中心、訂單、充值申請、付款、退款及客服入口
- `/account/chat` 一對一聊天室
- `/account/notifications` 通知中心
- `/account/loyalty` 會員等級、點數流水帳及推薦碼
- `/account/reviews` 已完成訂單評價
- `/account/tickets` 客服工單
- `/reviews` 公開已核准評價

## 主要管理路由

- `/admin` 營運總覽
- `/admin/products` 商品管理
- `/admin/orders` 訂單管理
- `/admin/payments` 付款審核
- `/admin/topups` 充值審核
- `/admin/refunds` 退款審核
- `/admin/members` 會員管理及點數調整
- `/admin/suppliers` 供應商及報價
- `/admin/purchasing` 採購單
- `/admin/deliveries` 發貨紀錄
- `/admin/tickets` 客服工單
- `/admin/staff` 員工及細項權限
- `/admin/payroll` 薪資及抽成
- `/admin/service-fees` 客服費
- `/admin/analytics` 營運統計
- `/admin/marketing` 優惠券
- `/admin/reviews` 評價審核
- `/admin/loyalty` 會員等級、點數、推薦及評價門檻設定
- `/admin/audit` 操作稽核
- `/admin/settings` 功能開關

## 第八階段新增功能

### 評價

- 僅已發貨或已完成訂單可評價。
- 可對訂單商品或商店整體評價，1 至 5 星，文字最多 1000 字。
- 支援匿名顯示。
- 非五星評價進入一般審核；短時間評價達設定門檻後進入 `HIGHER_APPROVAL`，需要 `reviews.high_approve` 權限。
- 核准評價會進入公開評價頁；若設定 `DISCORD_REVIEW_CHANNEL_ID`，也會進入 Discord Outbox。
- Discord 訊息需在管理端手動執行 Outbox dispatch。

### 會員等級

- 可設定銀卡、金卡、鑽石卡累積消費門檻。
- 完成全額付款時自動重新計算會員等級。
- 管理員手動指定等級時會鎖定人工設定；可在會員管理頁解除鎖定。
- 管理員可手動執行全體會員等級重新計算。

### 點數

- 消費完成後依設定回饋點數。
- 購物車可使用點數折抵；可設定每點折抵金額及折抵比例上限。
- 點數增加、扣除、消費折抵及退款返還均記錄於 `PointsLedger`。
- 退款時按退款比例返還原先折抵點數；全額退款會返還剩餘可返還點數。
- 管理員可在會員管理頁調整點數，需輸入原因並留下稽核紀錄。

### 推薦碼

- 註冊會員會自動取得唯一推薦碼，可在註冊時輸入推薦碼。
- 被推薦會員首次完成全額付款時，依設定向推薦人及被推薦人發放點數。
- 推薦關係每位被推薦會員只建立一次；推薦功能受 `marketing.referrals` 全站開關控制。

## API 主要端點（新增／擴充）

- `POST /api/reviews`、`GET /api/reviews/mine`：會員建立及查看評價。
- `GET /api/public-reviews`：公開已核准評價。
- `GET /api/admin/reviews`、`PATCH /api/admin/reviews/:id`：管理員審核。
- `GET /api/loyalty`：會員等級、點數、推薦碼及點數流水帳。
- `GET/PATCH /api/admin/loyalty`：會員等級、點數及評價門檻設定。
- `GET /api/admin/loyalty/referrals`：推薦關係清單。
- `POST /api/admin/loyalty/recalculate-tiers`：重新計算非人工鎖定會員等級。
- `POST /api/admin/points/:userId/adjust`：管理員調整點數。
- `POST /api/orders` 可帶 `pointsToUse`，建立訂單時由 API 再次驗證點數及折抵上限。

## 功能開關

全站開關採用 `FeatureSwitch`，目前已在以下主要流程接入檢查：商城前台、會員註冊、銀行轉帳、無卡存款、促銷優惠券、自動採購、Discord 通知及推薦獎勵。全站關閉會阻擋相應 API；模組／單項開關資料結構及管理 API 已存在，但不是每一個既有 API 都已逐一接上，正式上線前仍須完成全模組盤點。

## Discord 設定

- `DISCORD_BOT_TOKEN`：既有 Bot Token。
- `DISCORD_INBOUND_SECRET`：Discord 回傳網站時的共用密鑰。
- `DISCORD_REVIEW_CHANNEL_ID`：核准評價要發布的頻道 ID。
- Outbox 需由有 `integrations.manage` 權限的管理員手動執行發送。
- 不要把 Token 寫進程式碼、前端或 Git。

## 權限

- `OWNER` 為最高管理員。
- `STAFF` 預設拒絕，須逐項授予模組／動作權限。
- 一般會員不能呼叫管理 API。
- 重要設定及操作會寫入 AuditLog。

## 已知限制與正式上線前待辦

1. 真實金流、銀行收款核對、退款出款尚未串接；目前付款與退款是內部測試流程。
2. 供應商 API 尚未逐家串接；AUTO／ASSISTED 採購目前不會向供應商下真實訂單。
3. 自動發貨尚未完成；DeliveryRecord 是測試發貨紀錄。
4. Discord 只提供 Outbox 與 Inbound 基礎；沒有自動建立頻道／Thread 的流程，Outbox 需要手動 dispatch。
5. 首頁及商品詳情已改為優先讀取資料庫商品，API 無法連線時才回退至靜態測試資料；正式環境需設定 API_INTERNAL_URL 指向 API 服務。
6. 聊天室使用輪詢，不是 WebSocket；Redis 尚未承接所有背景工作。
7. `FeatureSwitch` 全站層級已接入部分主要流程，模組及單項開關尚未全 API 覆蓋。
8. 尚未完成完整型別檢查、Prisma validate、migration baseline、資料庫整合測試、前後端 build 及真實 Discord 測試。
9. 尚未完成正式環境所需的 Email 驗證、密碼重設、CSRF／完整安全標頭稽核、完整備份還原演練、財務對帳及滲透測試。
10. 餘額與點數部分流程雖採 transaction，但正式上線前仍需做高併發測試、財務流水對帳與冪等性檢查。

## 測試狀態

安裝依賴後可執行 `npm run check:syntax` 進行 TS／TSX 語法轉譯檢查；完整型別檢查使用 `npm run typecheck`。

- 已對目前 42 個 TS／TSX 檔案執行 TypeScript `transpileModule` 語法轉譯檢查：0 個語法錯誤。
- 此環境無法完成 npm 依賴安裝（安裝命令逾時），因此未能執行 `tsc --noEmit`、Prisma validate／generate、Next.js build、NestJS build 或資料庫整合測試。
- 不可將此交付描述為已通過完整測試或可直接正式營運。

## Phase 9.1 security baseline

- API responses receive basic security headers and `Cache-Control: no-store`.
- API rate limits: login 8 requests/IP/minute, registration 4 requests/IP/hour, general API 600 requests/IP/minute. These counters are in-memory and reset on restart; multi-instance production must use a shared Redis-backed limiter at the edge or application layer.
- Production startup requires `JWT_SECRET` (32+ characters) and an explicit `CORS_ORIGIN`; wildcard CORS is rejected. Generate a unique secret with `openssl rand -base64 48`; never deploy the example value.
- JWT access tokens are limited to 2 hours and checked against fixed issuer/audience. Development without `JWT_SECRET` uses a random per-process secret, invalidating tokens after restart.
- Login input and bearer-token lengths are bounded. Referral codes use cryptographic randomness.
- These measures are a baseline, not a completed security audit. Production still requires HTTPS, secret management, Redis-backed rate limiting, dependency scanning, backups/restore drills, and end-to-end authorization tests.

## Phase 9.2：交易安全強化

本階段在 Phase 9.1 基礎上補強會影響金額、庫存及履約狀態的併發操作：

- 付款審核先以條件式狀態更新 claim 待審付款，避免同一付款被重複確認。
- 退款審核以條件式狀態更新 claim 退款，並以訂單目前已付款金額作為原子扣減上限，避免多筆退款合計超過可退金額。
- 充值審核先 claim 待審申請，避免重複入帳。
- 發貨改為資料庫交易，只有訂單仍處於可發貨狀態時才能轉為已發貨並建立發貨紀錄。
- 訂單狀態調整使用 compare-and-set，取消訂單回補庫存只會在狀態轉換成功時執行一次。
- Discord Outbox 加入 PROCESSING claim、五分鐘逾時回收、10 秒 HTTP timeout、最多 8 次嘗試及 FAILED_PERMANENT 終止狀態；傳送穩定 nonce 降低重試重複訊息。此流程仍屬 at-least-once，不能保證跨所有網路故障 exactly-once。
- 為付款、退款、充值、餘額流水、發貨及 Discord Outbox 查詢新增索引。

### Phase 9.2 資料庫更新

V10.1 新增初始 migration：`prisma/migrations/20261214130000_init/migration.sql`，包含 36 個 Prisma models、scalar 欄位、關聯外鍵、unique constraints 及索引。另保留 `20261214140000_phase9_transaction_indexes` 增量 migration，供既有 Phase 9.2 資料庫升級；該 migration 使用 `IF NOT EXISTS`，新資料庫執行 baseline 後會安全略過已存在的索引與欄位。

全新空資料庫：

```bash
npx prisma migrate deploy
npx prisma generate
```

既有資料庫若曾用 `prisma db push` 建立，請先備份並比對資料庫結構；只有確認與 baseline 完全一致時，才可執行 `npx prisma migrate resolve --applied 20261214130000_init`。不要在有既有資料的資料庫直接執行初始 migration，也不要把 `prisma db push` 當成正式環境升級流程。

### 檢查

```bash
npm run check:syntax
npm run check:transactions
npm run check:migration
npm run typecheck
npx prisma validate
npm run build
```

`check:transactions` 是程式碼結構檢查，不等同於真實資料庫併發整合測試。完整型別檢查、Prisma 驗證、Migration 實際套用及 production build 必須在安裝依賴並連接測試 PostgreSQL 的環境完成。

## Phase 10.0：部署準備與營運工具

- 新增 `/api/health/live` 與 `/api/health/ready`；後者會實際測試 PostgreSQL 連線。
- 啟用 NestJS graceful shutdown hooks。
- Rate limit 可透過 `TRUST_PROXY=true` 讀取受信任反向代理覆寫的第一個 `X-Forwarded-For`；只有在 API 不直接暴露公網、且代理會覆寫該標頭時才可啟用。Rate limit 仍是單一程序記憶體版本，多副本部署前必須改成共享 Redis／邊緣限流。
- 註冊密碼增加 bcrypt 72 UTF-8 bytes 上限，避免 bcrypt 靜默截斷造成使用者誤解；登入保留既有密碼相容性。
- 新增 `scripts/validate-env.cjs`、`scripts/release-preflight.cjs`、PostgreSQL 備份及需明確確認的還原腳本。
- 新增 API／Web Dockerfile、`compose.production.yml`、`.dockerignore`。
- Next.js 設定改為 `next.config.js`，避免 production runtime 需要額外 TypeScript loader。
- 新增 `DEPLOYMENT_PHASE10.md` 部署與維運說明。

### Phase 10 檢查

已執行：

- 42 個 TypeScript／TSX 檔案語法轉譯檢查：0 語法錯誤。
- 9 項交易安全結構檢查：通過。
- 8 項 release 結構檢查：通過。
- JavaScript 腳本與 Next 設定 `node --check`：通過。
- ZIP 完整性：交付前檢查。

尚未執行／通過：完整 workspace 安裝、TypeScript 型別檢查、Prisma validate／generate、前後端 production build、Docker image build、PostgreSQL 整合及併發測試、備份還原演練。當前環境無 Docker CLI，亦無可連線的測試 PostgreSQL。

**正式上線阻擋項目：**V10.1 已新增初始 baseline migration，並通過結構覆蓋檢查，但尚未在真實 PostgreSQL 測試資料庫執行。仍須完成 Prisma validate／generate、migration 實際套用、前後端 build、DB／併發整合測試、備份還原演練及安全稽核。真實金流、供應商 API、自動發貨及 Discord Bot 實際串接也尚未完成。保持 `APP_MODE=simulation`。


## V10.1：Migration 基線與發布驗收補強

- 新增完整初始 PostgreSQL migration：36 張資料表、32 個外鍵、34 個索引（含 unique indexes）。
- 保留 Phase 9.2 增量 migration，供舊資料庫升級；新 baseline 已含相同欄位／索引，增量 migration 以 `IF NOT EXISTS` 避免重複建立。
- 新增 `scripts/check-migration.cjs`，檢查 Prisma schema 的模型、scalar 欄位、relation 外鍵、unique constraints 及 indexes 是否有對應 SQL。
- 新增 `npm run check:migration`，並納入 `npm run check:release`。
- 目前完成的是結構覆蓋驗證，不是 PostgreSQL 實際執行驗證；正式上線前仍須在空白 PostgreSQL 測試資料庫套用 migration。

## 最終驗收

請依 `FINAL_ACCEPTANCE_CHECKLIST.md` 由本機測試、業務流程、Docker 部署、備份還原逐項驗收。正式金流、供應商 API 與 Discord 實際通知仍需各服務憑證與沙盒驗證；在此之前保持 `APP_MODE=simulation`。

## Gmail SMTP（選用）

商城 API 支援 Gmail SMTP。先在 Google 帳戶開啟兩步驟驗證，再建立 Google「應用程式密碼」。不要使用一般 Google 登入密碼，也不要把憑證貼到聊天、前端程式碼或 Git。

在 API 伺服器的 `.env` 設定：

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=你的商城Gmail完整地址
SMTP_PASS=Google應用程式密碼
MAIL_FROM=你的商城Gmail完整地址
```

重新啟動 API 後，以最高管理員登入後台「設定」，按「寄送測試郵件」。測試信會寄到目前登入的最高管理員帳號 Email。未設定 SMTP 時，商城不會假裝寄送成功。

目前此版本先提供 SMTP 連線與管理員測試寄信；會員註冊驗證、密碼重設、訂單事件郵件佇列及寄信紀錄仍屬後續工作，不能視為已完成。
