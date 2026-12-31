CREATE INDEX IF NOT EXISTS "Payment_orderId_status_idx" ON "Payment"("orderId", "status");
CREATE INDEX IF NOT EXISTS "BalanceEntry_userId_createdAt_idx" ON "BalanceEntry"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "BalanceEntry_orderId_idx" ON "BalanceEntry"("orderId");
CREATE INDEX IF NOT EXISTS "DeliveryRecord_orderId_status_idx" ON "DeliveryRecord"("orderId", "status");
CREATE INDEX IF NOT EXISTS "TopUpRequest_userId_status_createdAt_idx" ON "TopUpRequest"("userId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "Refund_orderId_status_idx" ON "Refund"("orderId", "status");
ALTER TABLE "DiscordOutbox" ADD COLUMN IF NOT EXISTS "lockedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "DiscordOutbox_status_createdAt_idx" ON "DiscordOutbox"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "DiscordOutbox_status_lockedAt_idx" ON "DiscordOutbox"("status", "lockedAt");
