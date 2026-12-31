# DELTA SUPPLY｜Phase 8 專案交接

## 目前狀態

此專案由 phase7 ZIP 延續，沒有重建既有架構。Phase 8 已加入評價審核、會員等級自動升級、點數帳本、點數折抵、推薦碼與推薦獎勵、未讀數及管理頁面。

## 新增資料模型／欄位

- `User.referralCode`：會員唯一推薦碼。
- `User.tierManuallySet`：人工設定等級鎖定旗標。
- `Order.pointsAwarded`、`pointsUsed`、`pointsDiscount`：點數回饋與折抵快照。
- `Review`：訂單／商品評價、匿名、審核狀態、審核備註及唯一 reviewKey。
- `PointsLedger`：點數增加、折抵、退款返還及獎勵撤回流水。
- `Referral`：推薦人、被推薦人、狀態及獎勵快照。
- `LoyaltySetting`：等級門檻、點數比例、推薦獎勵及評價頻率門檻。

## 新增 API

- `POST /api/reviews`、`GET /api/reviews/mine`
- `GET /api/public-reviews`
- `GET /api/admin/reviews`、`PATCH /api/admin/reviews/:id`
- `GET /api/loyalty`
- `GET/PATCH /api/admin/loyalty`
- `GET /api/admin/loyalty/referrals`
- `POST /api/admin/loyalty/recalculate-tiers`
- `POST /api/admin/points/:userId/adjust`
- `GET /api/chat/unread-count`
- `GET /api/notifications/unread-count`
- `/api/chat/conversations` 回傳每個聊天室 `unreadCount`
- `POST /api/orders` 接受 `pointsToUse`

## 新增前端頁面

- `/reviews`
- 首頁與商品詳情改為優先讀取資料庫商品，API 不可用時回退靜態測試商品。
- `/account/reviews`
- `/account/loyalty`
- `/admin/reviews`
- `/admin/loyalty`
- 導覽列加入聊天室及通知未讀數。
- 購物車加入點數折抵試算及使用點數欄位。
- 會員管理加入人工等級鎖定與點數調整。

## 主要業務邏輯

- 評價只能由已發貨或已完成訂單的擁有者提交；非五星需審核，短時間大量評價進入 `HIGHER_APPROVAL`，要求 `reviews.high_approve` 權限。
- 核准評價會建立 Discord Outbox；設定 `DISCORD_REVIEW_CHANNEL_ID` 後，dispatch 可發送至頻道。
- 訂單全額付款時回饋點數並計算會員等級；手動設定等級會鎖定自動升級。
- 推薦會員首次全額付款時發放推薦人與被推薦人點數；全額退款時撤回相關消費／推薦獎勵點數。
- 點數折抵及退款返還寫入 PointsLedger；部分退款按比例返還原先折抵點數。
- 餘額付款、無卡存款、充值、退款及人工餘額調整加入會員列更新鎖，降低並行讀寫造成的重複扣款風險。
- FeatureSwitch 全站開關已接入主要流程：商城前台、會員註冊、銀行轉帳、無卡存款、人工付款審核、促銷、推薦、自動採購及 Discord 通知。

## 開發啟動

1. 複製 `.env.example` 為 `.env`，設定 32 字元以上 JWT_SECRET、ADMIN_EMAIL、ADMIN_PASSWORD。
2. `npm install`
3. `docker compose up -d`
4. `npm run db:sync`
5. `npm run db:generate`
6. `npm run db:seed`
7. `npm run dev`

## 測試結果與限制

- 已執行 TS／TSX 語法轉譯檢查：43 個檔案，0 個語法錯誤。
- npm registry DNS 查詢失敗（EAI_AGAIN），因此依賴安裝逾時。
- 未能執行完整 `tsc --noEmit`、Prisma validate／generate、前後端 build、資料庫整合測試及 Discord 實際發送。
- Phase7 專案沒有完整 migration history；目前本機使用 `prisma db push`。正式部署前必須建立 baseline migration、備份並檢查資料庫差異。
- 首頁及商品詳情仍有靜態測試資料；供應商 API、真實金流、自動採購、自動發貨、WebSocket、Email 驗證、密碼重設及全模組 FeatureSwitch 覆蓋尚未完成。
- 不可把此版本當作正式收款或正式營運版本。
