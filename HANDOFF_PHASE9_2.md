# 三角洲行動自動購買商城｜Phase 9.2 交接

## 本階段目標
補強交易一致性及重複操作防護，尤其是付款、退款、充值、發貨及取消訂單回補庫存。

## 程式變更
- `apps/api/src/modules.ts`
  - 管理員付款審核：使用 `payment.updateMany` 條件 claim `REVIEWING/PENDING`，只有成功 claim 才能繼續入帳及更新訂單。
  - 管理員退款審核：使用 `refund.updateMany` claim `REVIEWING`；核准前檢查目前 paidAmount，並使用 `order.updateMany` 搭配 `paidAmount >= refund.amount` 原子扣減。退款、餘額、點數及稽核操作仍在同一 DB transaction，任一步驟失敗會回滾。
  - 充值審核：使用條件式 `topUpRequest.updateMany` claim，避免重複建立餘額入帳。
  - 發貨：整個流程改成 transaction；使用訂單狀態條件更新，只允許可發貨狀態轉成 `DELIVERED`，並在同一 transaction 建立 DeliveryRecord、OrderEvent、AuditLog。
  - 管理員訂單狀態調整：使用原狀態 compare-and-set，避免兩個並行取消操作重複回補庫存。
- `prisma/schema.prisma`：新增付款、餘額流水、發貨、充值、退款查詢索引。
- `prisma/migrations/20261214140000_phase9_transaction_indexes/migration.sql`：建立對應 PostgreSQL 索引並新增 DiscordOutbox.lockedAt。
- `scripts/check-transaction-safety.cjs`：新增程式結構檢查。
- `package.json`：新增 `npm run check:transactions`。

## 已執行檢查
- `node scripts/check-syntax.cjs`：43 個 TypeScript 檔案語法檢查通過。
- `node scripts/check-transaction-safety.cjs`：檢查 9 項交易與 Discord Outbox 安全結構。
- `npm run typecheck`：目前環境沒有安裝 npm dependencies，失敗原因包含找不到 NestJS、Prisma Client、Node typings 等；不可視為程式型別錯誤已排除，也不可宣稱 typecheck 通過。
- Prisma validate、generate、真實 DB migration、前後端 build、併發整合測試仍待有依賴及 PostgreSQL 的環境執行。

## 仍待完成的重要項目
1. 以測試 PostgreSQL 驗證並行付款／退款／充值／發貨，包含兩個管理員同時點擊。
2. 導入 Redis 共用限流，替代目前 process-local limiter。
3. 將前端 Bearer token localStorage 改為 HttpOnly Secure SameSite cookie，並完成 CSRF 防護。
4. 建立供應商 API adapter、簽章驗證、重試／冪等鍵、採購狀態機；真實串接需供應商文件及測試憑證。
5. Discord outbox worker 的重試、死信及真實 Bot 測試。
6. 真實金流只可在取得服務商文件與測試環境後串接；目前付款均為人工審核／測試帳本，不可宣稱已接通銀行或金流。
7. 完成完整 RBAC 矩陣、依賴弱點掃描、CSP、備份還原、部署及滲透測試。

## Migration 提醒
目前只有增量 migration，假設 Phase 7/8 資料表已經存在；尚無完整空資料庫 baseline migration。既有資料庫備份後可使用 `npx prisma migrate deploy`。全新開發資料庫先 `npx prisma db push` 建立 schema；正式環境需先補齊並審核 baseline migration。

## 安全提醒
目前仍是內部測試專案。不要把真實客戶資料、正式金流憑證或供應商密鑰放入 ZIP、Git 或前端環境變數。正式啟用前必須先在隔離測試資料庫驗證所有交易與權限流程。
