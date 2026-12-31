# CT Shop / 三角洲行動商城｜V11.1 Email 整合交接

## 基礎版本
以 `delta-mall-v11.0.0-candidate` 為基礎增量修改，未刪除既有功能。

## 本次新增
- API 新增 `EmailService`，使用 Nodemailer 對接 SMTP。
- 預設可設定 Gmail SMTP：`smtp.gmail.com:587`，使用 STARTTLS，最低 TLS 1.2。
- SMTP 憑證只從 API 環境變數讀取，不提供前端讀取端點。
- 新增 `POST /api/admin/email/test`，僅最高管理員 OWNER 可呼叫。
- 測試郵件只寄到目前登入的最高管理員帳號 Email，不能指定任意收件者。
- 成功測試會寫入 AuditLog；SMTP 未設定或失敗時回傳錯誤，不回報假成功。
- 後台「設定」新增寄送測試郵件按鈕。
- 新增 `EMAIL_SETUP.md`、README 設定說明及環境變數檢查。

## 環境變數
```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=完整Gmail地址
SMTP_PASS=Google應用程式密碼
MAIL_FROM=完整Gmail地址
```
`SMTP_PASS` 必須是 Google 應用程式密碼，不是一般 Google 登入密碼。不要將真實憑證放進 ZIP、Git 或聊天訊息。

## 本次檢查結果
- TypeScript/TSX 語法轉譯：43 個檔案，0 syntax errors。
- 交易安全結構檢查：9 項通過。
- Prisma migration 結構檢查：36 個模型涵蓋檢查通過。
- 安全強化結構檢查：7 項通過。
- Release preflight：8 項通過。
- Email 整合結構檢查：8 項通過。
- ZIP integrity 與 SHA-256 於打包後另行核對。

## 尚未完成／不可宣稱完成
- 本環境未能完成 npm install（命令逾時），因此尚未做依賴安裝後的 TypeScript typecheck、Nest build、Next build 或真實 SMTP 寄送測試。
- 目前只加入 SMTP 測試信；會員 Email 驗證、忘記密碼、訂單通知、郵件佇列、重試排程、寄信紀錄後台尚未完成。
- Gmail 個人帳戶有寄送限制，不適合大量商業通知。
- 此版本仍是內部模擬測試候選版，不可直接正式收款或公開營運。
