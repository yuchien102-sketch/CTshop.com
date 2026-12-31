CREATE TABLE "ShopSetting" ("id" TEXT NOT NULL DEFAULT 'default', "paymentTimeoutHours" INTEGER NOT NULL DEFAULT 24, "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "ShopSetting_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "OrderHold" ("id" TEXT NOT NULL, "orderId" TEXT NOT NULL, "userId" TEXT NOT NULL, "amount" INTEGER NOT NULL, "status" TEXT NOT NULL DEFAULT 'HELD', "expiresAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "OrderHold_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OrderHold_orderId_status_idx" ON "OrderHold"("orderId", "status");
CREATE INDEX "OrderHold_userId_status_idx" ON "OrderHold"("userId", "status");
CREATE INDEX "OrderHold_status_expiresAt_idx" ON "OrderHold"("status", "expiresAt");
