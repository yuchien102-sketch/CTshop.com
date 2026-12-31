CREATE TABLE "OrderGameInfo" (
  "orderId" TEXT NOT NULL,
  "sealed" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrderGameInfo_pkey" PRIMARY KEY ("orderId")
);
