# 三角洲行動自動購買商城｜Phase 9.1 交接

## 本階段變更
- API 安全回應標頭：nosniff、DENY frame、no-referrer、限制瀏覽器功能、no-store。
- 登入限流：每來源 IP 每分鐘 8 次。
- 註冊限流：每來源 IP 每小時 4 次。
- 一般 API 限流：每來源 IP 每分鐘 600 次。
- 目前 limiter 是單程序記憶體計數，重啟歸零；正式多副本部署必須改用 Redis 或反向代理層共享限流。
- 正式環境強制 JWT_SECRET 至少 32 字元、CORS_ORIGIN 明確設定，拒絕萬用 CORS。
- JWT 有效期由 8 小時縮短為 2 小時，加入固定 issuer/audience 驗證。
- 開發環境未設定 JWT_SECRET 時使用每次啟動隨機產生的密鑰；伺服器重啟會使舊 token 失效。
- 限制登入密碼及 Bearer token 長度；推薦碼改用 crypto.randomBytes。

## 尚未完成／不可宣稱完成
- 尚未完成完整角色與每條管理 API 的授權矩陣測試。
- 尚未把前端 localStorage token 改為 HttpOnly Secure SameSite cookie。
- 尚未導入 Redis 共用限流、CSRF 防護、完整 CSP、WAF。
- 尚未完成依賴弱點掃描、完整 tsc、Prisma validate/migrate、DB integration tests、前後端 production build。
- 尚未完成多副本、負載、滲透測試。
- 真實金流、供應商 API、自動採購及 Discord 真實環境串接仍須服務商憑證與設定。

## 驗證方式
- `npm run check:syntax`
- `npm run typecheck`
- `npx prisma validate`
- `npx prisma generate`
- `npm run build`
