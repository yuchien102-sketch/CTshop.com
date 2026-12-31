CREATE TABLE "AccountStock" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "sealed" TEXT NOT NULL,
  "orderId" TEXT,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccountStock_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AccountStock_productId_orderId_idx" ON "AccountStock"("productId", "orderId");
