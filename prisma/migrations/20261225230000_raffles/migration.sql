ALTER TABLE "Coupon" ADD COLUMN "perUserOnce" BOOLEAN NOT NULL DEFAULT true;
DROP INDEX "CouponRedemption_couponId_userId_key";
CREATE INDEX "CouponRedemption_couponId_userId_idx" ON "CouponRedemption"("couponId", "userId");
CREATE TABLE "Raffle" (
  "id" TEXT NOT NULL, "title" TEXT NOT NULL, "prize" TEXT NOT NULL, "quantity" INTEGER NOT NULL, "perUserLimit" INTEGER NOT NULL DEFAULT 1,
  "closesAt" TIMESTAMP(3) NOT NULL, "drawAt" TIMESTAMP(3) NOT NULL, "drawnAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Raffle_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "RaffleEntry" (
  "id" TEXT NOT NULL, "raffleId" TEXT NOT NULL, "userId" TEXT NOT NULL, "won" BOOLEAN NOT NULL DEFAULT false, "deliveredAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RaffleEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RaffleEntry_raffleId_userId_idx" ON "RaffleEntry"("raffleId", "userId");
ALTER TABLE "RaffleEntry" ADD CONSTRAINT "RaffleEntry_raffleId_fkey" FOREIGN KEY ("raffleId") REFERENCES "Raffle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
