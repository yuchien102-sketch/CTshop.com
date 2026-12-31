-- Initial PostgreSQL schema for DELTA SUPPLY.
-- Prisma Client generates cuid() values; IDs intentionally have no database default.
CREATE TYPE "UserRole" AS ENUM ('OWNER', 'STAFF', 'MEMBER');
CREATE TYPE "OrderStatus" AS ENUM ('PENDING_PAYMENT', 'PAYMENT_REVIEW', 'PAID', 'PURCHASING', 'SUPPLIER_PROCESSING', 'VERIFYING', 'WAITING_DELIVERY', 'DELIVERED', 'COMPLETED', 'OVERDUE', 'CANCELLED', 'REFUNDING');
CREATE TYPE "AutomationMode" AS ENUM ('AUTO', 'ASSISTED', 'MANUAL');
CREATE TYPE "InventoryMode" AS ENUM ('FIXED', 'UNLIMITED', 'SUPPLIER', 'RENTAL', 'MANUAL');
CREATE TYPE "PaymentMethod" AS ENUM ('BANK_TRANSFER', 'CASH_DEPOSIT', 'BALANCE');
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'REVIEWING', 'CONFIRMED', 'REJECTED', 'REFUNDED');

CREATE TABLE "User" (
  "id" TEXT NOT NULL, "email" TEXT NOT NULL, "passwordHash" TEXT, "displayName" TEXT, "discordId" TEXT,
  "role" "UserRole" NOT NULL DEFAULT 'MEMBER', "tier" TEXT NOT NULL DEFAULT 'NORMAL', "points" INTEGER NOT NULL DEFAULT 0,
  "referralCode" TEXT, "tierManuallySet" BOOLEAN NOT NULL DEFAULT false, "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  "showReadReceipts" BOOLEAN NOT NULL DEFAULT true, "showTypingStatus" BOOLEAN NOT NULL DEFAULT true, "showOnlineStatus" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "StaffPermission" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "module" TEXT NOT NULL, "action" TEXT NOT NULL,
  "allowed" BOOLEAN NOT NULL DEFAULT false, "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "StaffPermission_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "FeatureSwitch" (
  "id" TEXT NOT NULL, "key" TEXT NOT NULL, "scope" TEXT NOT NULL, "scopeId" TEXT, "enabled" BOOLEAN NOT NULL DEFAULT false,
  "updatedBy" TEXT, "reason" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "FeatureSwitch_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Category" (
  "id" TEXT NOT NULL, "name" TEXT NOT NULL, "slug" TEXT NOT NULL, "parentId" TEXT, "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true, CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Product" (
  "id" TEXT NOT NULL, "code" TEXT NOT NULL, "name" TEXT NOT NULL, "description" TEXT, "categoryId" TEXT,
  "price" INTEGER NOT NULL, "originalPrice" INTEGER, "inventoryMode" "InventoryMode" NOT NULL DEFAULT 'FIXED',
  "stock" INTEGER NOT NULL DEFAULT 0, "stockDisplay" TEXT NOT NULL DEFAULT 'IN_STOCK', "stockCustomText" TEXT,
  "automationMode" "AutomationMode" NOT NULL DEFAULT 'MANUAL', "isPublished" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ProductVariant" (
  "id" TEXT NOT NULL, "productId" TEXT NOT NULL, "name" TEXT NOT NULL, "price" INTEGER NOT NULL,
  "stock" INTEGER NOT NULL DEFAULT 0, "sku" TEXT, "isActive" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "ProductVariant_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Order" (
  "id" TEXT NOT NULL, "orderNo" TEXT NOT NULL, "userId" TEXT NOT NULL, "status" "OrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
  "subtotal" INTEGER NOT NULL, "total" INTEGER NOT NULL, "paidAmount" INTEGER NOT NULL DEFAULT 0, "discountAmount" INTEGER NOT NULL DEFAULT 0,
  "paymentDueAt" TIMESTAMP(3), "expectedPaymentAt" TIMESTAMP(3), "extendedCount" INTEGER NOT NULL DEFAULT 0,
  "isArchived" BOOLEAN NOT NULL DEFAULT false, "deletedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, "pointsAwarded" BOOLEAN NOT NULL DEFAULT false, "pointsUsed" INTEGER NOT NULL DEFAULT 0,
  "pointsDiscount" INTEGER NOT NULL DEFAULT 0, CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "OrderItem" (
  "id" TEXT NOT NULL, "orderId" TEXT NOT NULL, "productId" TEXT, "productName" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL, "unitPrice" INTEGER NOT NULL, "totalPrice" INTEGER NOT NULL, "costSnapshot" INTEGER,
  CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Payment" (
  "id" TEXT NOT NULL, "orderId" TEXT NOT NULL, "method" "PaymentMethod" NOT NULL, "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
  "amount" INTEGER NOT NULL, "proofUrl" TEXT, "paidAt" TIMESTAMP(3), "reviewedBy" TEXT, "reviewNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "pointsAwarded" BOOLEAN NOT NULL DEFAULT false,
  "pointsUsed" INTEGER NOT NULL DEFAULT 0, "pointsDiscount" INTEGER NOT NULL DEFAULT 0, CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "BalanceEntry" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "type" TEXT NOT NULL, "amount" INTEGER NOT NULL,
  "balanceBefore" INTEGER NOT NULL, "balanceAfter" INTEGER NOT NULL, "source" TEXT, "expiresAt" TIMESTAMP(3),
  "orderId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "BalanceEntry_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Supplier" (
  "id" TEXT NOT NULL, "code" TEXT NOT NULL, "name" TEXT NOT NULL, "contactName" TEXT, "contactInfo" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE', "notes" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "SupplierQuote" (
  "id" TEXT NOT NULL, "supplierId" TEXT NOT NULL, "productId" TEXT NOT NULL, "unitCost" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'TWD', "leadTimeHours" INTEGER, "isPreferred" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "SupplierQuote_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PurchaseOrder" (
  "id" TEXT NOT NULL, "purchaseNo" TEXT NOT NULL, "supplierId" TEXT NOT NULL, "orderId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING', "totalCost" INTEGER NOT NULL, "automationMode" TEXT NOT NULL DEFAULT 'MANUAL',
  "notes" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PurchaseOrderItem" (
  "id" TEXT NOT NULL, "purchaseOrderId" TEXT NOT NULL, "productId" TEXT NOT NULL, "productName" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL, "unitCost" INTEGER NOT NULL, "totalCost" INTEGER NOT NULL,
  CONSTRAINT "PurchaseOrderItem_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "DeliveryRecord" (
  "id" TEXT NOT NULL, "deliveryNo" TEXT NOT NULL, "orderId" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'PENDING',
  "channel" TEXT NOT NULL DEFAULT 'WEBSITE', "payload" JSONB NOT NULL, "createdBy" TEXT, "deliveredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "DeliveryRecord_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "DiscordOutbox" (
  "id" TEXT NOT NULL, "eventType" TEXT NOT NULL, "channelId" TEXT, "threadId" TEXT, "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING', "attempts" INTEGER NOT NULL DEFAULT 0, "lastError" TEXT, "lockedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "sentAt" TIMESTAMP(3), CONSTRAINT "DiscordOutbox_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Ticket" (
  "id" TEXT NOT NULL, "ticketNo" TEXT NOT NULL, "userId" TEXT NOT NULL, "orderId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'OPEN', "priority" TEXT NOT NULL DEFAULT 'NORMAL', "assignedTo" TEXT,
  "discordThreadId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "Ticket_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "TicketMessage" (
  "id" TEXT NOT NULL, "ticketId" TEXT NOT NULL, "senderId" TEXT NOT NULL, "body" TEXT NOT NULL,
  "attachmentUrl" TEXT, "isInternal" BOOLEAN NOT NULL DEFAULT false, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TicketMessage_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Review" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "orderId" TEXT, "reviewKey" TEXT, "productId" TEXT, "ticketId" TEXT,
  "rating" INTEGER NOT NULL, "content" TEXT, "isAnonymous" BOOLEAN NOT NULL DEFAULT false, "status" TEXT NOT NULL DEFAULT 'PENDING',
  "moderationNote" TEXT, "reviewedBy" TEXT, "reviewedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AuditLog" (
  "id" TEXT NOT NULL, "actorId" TEXT, "action" TEXT NOT NULL, "targetType" TEXT NOT NULL, "targetId" TEXT,
  "before" JSONB, "after" JSONB, "reason" TEXT, "ip" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "OrderEvent" (
  "id" TEXT NOT NULL, "orderId" TEXT NOT NULL, "type" TEXT NOT NULL, "description" TEXT NOT NULL,
  "actorId" TEXT, "metadata" JSONB, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderEvent_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Promotion" (
  "id" TEXT NOT NULL, "name" TEXT NOT NULL, "type" TEXT NOT NULL, "value" INTEGER NOT NULL,
  "startsAt" TIMESTAMP(3), "endsAt" TIMESTAMP(3), "isActive" BOOLEAN NOT NULL DEFAULT false, "rules" JSONB,
  CONSTRAINT "Promotion_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Coupon" (
  "id" TEXT NOT NULL, "code" TEXT NOT NULL, "type" TEXT NOT NULL, "value" INTEGER NOT NULL,
  "usageLimit" INTEGER, "usedCount" INTEGER NOT NULL DEFAULT 0, "expiresAt" TIMESTAMP(3),
  "isActive" BOOLEAN NOT NULL DEFAULT true, CONSTRAINT "Coupon_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "TopUpRequest" (
  "id" TEXT NOT NULL, "requestNo" TEXT NOT NULL, "userId" TEXT NOT NULL, "amount" INTEGER NOT NULL,
  "method" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'REVIEWING', "proofUrl" TEXT, "reviewedBy" TEXT,
  "reviewNote" TEXT, "balanceEntryId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3), CONSTRAINT "TopUpRequest_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Refund" (
  "id" TEXT NOT NULL, "refundNo" TEXT NOT NULL, "orderId" TEXT NOT NULL, "paymentId" TEXT,
  "amount" INTEGER NOT NULL, "reason" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'REVIEWING',
  "method" TEXT NOT NULL DEFAULT 'BALANCE', "reviewedBy" TEXT, "reviewNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "reviewedAt" TIMESTAMP(3),
  CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "StaffProfile" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "baseSalary" INTEGER NOT NULL DEFAULT 0,
  "commissionRate" DOUBLE PRECISION NOT NULL DEFAULT 0, "salaryMode" TEXT NOT NULL DEFAULT 'FIXED',
  "isActive" BOOLEAN NOT NULL DEFAULT true, "note" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "StaffProfile_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PayrollRecord" (
  "id" TEXT NOT NULL, "staffId" TEXT NOT NULL, "period" TEXT NOT NULL, "baseAmount" INTEGER NOT NULL DEFAULT 0,
  "commissionAmount" INTEGER NOT NULL DEFAULT 0, "serviceFeeAmount" INTEGER NOT NULL DEFAULT 0,
  "adjustment" INTEGER NOT NULL DEFAULT 0, "totalAmount" INTEGER NOT NULL, "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "note" TEXT, "approvedBy" TEXT, "paidAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PayrollRecord_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ServiceFeeRecord" (
  "id" TEXT NOT NULL, "staffUserId" TEXT NOT NULL, "orderId" TEXT, "amount" INTEGER NOT NULL,
  "description" TEXT NOT NULL, "createdBy" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ServiceFeeRecord_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "CouponRedemption" (
  "id" TEXT NOT NULL, "couponId" TEXT NOT NULL, "userId" TEXT NOT NULL, "orderId" TEXT,
  "discountAmount" INTEGER NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CouponRedemption_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ChatConversation" (
  "id" TEXT NOT NULL, "participantAId" TEXT NOT NULL, "participantBId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ChatConversation_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ChatMessage" (
  "id" TEXT NOT NULL, "conversationId" TEXT NOT NULL, "senderId" TEXT NOT NULL, "body" TEXT NOT NULL,
  "editedAt" TIMESTAMP(3), "deletedAt" TIMESTAMP(3), "readAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ChatPresence" (
  "id" TEXT NOT NULL, "conversationId" TEXT NOT NULL, "userId" TEXT NOT NULL, "typingUntil" TIMESTAMP(3),
  "onlineUntil" TIMESTAMP(3), "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "ChatPresence_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "UserNotification" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "type" TEXT NOT NULL, "title" TEXT NOT NULL,
  "body" TEXT, "targetUrl" TEXT, "readAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserNotification_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PointsLedger" (
  "id" TEXT NOT NULL, "userId" TEXT NOT NULL, "amount" INTEGER NOT NULL, "balanceBefore" INTEGER NOT NULL,
  "balanceAfter" INTEGER NOT NULL, "type" TEXT NOT NULL, "source" TEXT NOT NULL, "orderId" TEXT,
  "expiresAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PointsLedger_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Referral" (
  "id" TEXT NOT NULL, "code" TEXT NOT NULL, "inviterId" TEXT NOT NULL, "inviteeId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'WAITING_FIRST_PURCHASE', "inviterPoints" INTEGER NOT NULL DEFAULT 0,
  "inviteePoints" INTEGER NOT NULL DEFAULT 0, "rewardAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Referral_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "LoyaltySetting" (
  "id" TEXT NOT NULL DEFAULT 'default', "autoUpgrade" BOOLEAN NOT NULL DEFAULT true,
  "silverSpend" INTEGER NOT NULL DEFAULT 1000, "goldSpend" INTEGER NOT NULL DEFAULT 5000,
  "diamondSpend" INTEGER NOT NULL DEFAULT 20000, "pointEarnPerAmount" INTEGER NOT NULL DEFAULT 100,
  "pointRedeemValue" INTEGER NOT NULL DEFAULT 1, "maxRedeemPercent" INTEGER NOT NULL DEFAULT 30,
  "referralInviterPoints" INTEGER NOT NULL DEFAULT 100, "referralInviteePoints" INTEGER NOT NULL DEFAULT 50,
  "reviewBurstLimit" INTEGER NOT NULL DEFAULT 3, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LoyaltySetting_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "User_referralCode_key" ON "User"("referralCode");
CREATE UNIQUE INDEX "StaffPermission_userId_module_action_key" ON "StaffPermission"("userId", "module", "action");
CREATE UNIQUE INDEX "FeatureSwitch_key_scope_scopeId_key" ON "FeatureSwitch"("key", "scope", "scopeId");
CREATE UNIQUE INDEX "Category_slug_key" ON "Category"("slug");
CREATE UNIQUE INDEX "Product_code_key" ON "Product"("code");
CREATE UNIQUE INDEX "Order_orderNo_key" ON "Order"("orderNo");
CREATE INDEX "Payment_orderId_status_idx" ON "Payment"("orderId", "status");
CREATE INDEX "BalanceEntry_userId_createdAt_idx" ON "BalanceEntry"("userId", "createdAt");
CREATE INDEX "BalanceEntry_orderId_idx" ON "BalanceEntry"("orderId");
CREATE UNIQUE INDEX "Supplier_code_key" ON "Supplier"("code");
CREATE UNIQUE INDEX "DeliveryRecord_deliveryNo_key" ON "DeliveryRecord"("deliveryNo");
CREATE INDEX "DeliveryRecord_orderId_status_idx" ON "DeliveryRecord"("orderId", "status");
CREATE INDEX "DiscordOutbox_status_createdAt_idx" ON "DiscordOutbox"("status", "createdAt");
CREATE INDEX "DiscordOutbox_status_lockedAt_idx" ON "DiscordOutbox"("status", "lockedAt");
CREATE UNIQUE INDEX "Ticket_ticketNo_key" ON "Ticket"("ticketNo");
CREATE UNIQUE INDEX "Review_reviewKey_key" ON "Review"("reviewKey");
CREATE UNIQUE INDEX "Review_orderId_productId_key" ON "Review"("orderId", "productId");
CREATE INDEX "Review_status_createdAt_idx" ON "Review"("status", "createdAt");
CREATE UNIQUE INDEX "Coupon_code_key" ON "Coupon"("code");
CREATE UNIQUE INDEX "TopUpRequest_requestNo_key" ON "TopUpRequest"("requestNo");
CREATE INDEX "TopUpRequest_userId_status_createdAt_idx" ON "TopUpRequest"("userId", "status", "createdAt");
CREATE UNIQUE INDEX "Refund_refundNo_key" ON "Refund"("refundNo");
CREATE INDEX "Refund_orderId_status_idx" ON "Refund"("orderId", "status");
CREATE UNIQUE INDEX "StaffProfile_userId_key" ON "StaffProfile"("userId");
CREATE UNIQUE INDEX "PayrollRecord_staffId_period_key" ON "PayrollRecord"("staffId", "period");
CREATE UNIQUE INDEX "CouponRedemption_couponId_userId_key" ON "CouponRedemption"("couponId", "userId");
CREATE UNIQUE INDEX "ChatConversation_participantAId_participantBId_key" ON "ChatConversation"("participantAId", "participantBId");
CREATE INDEX "ChatMessage_conversationId_createdAt_idx" ON "ChatMessage"("conversationId", "createdAt");
CREATE UNIQUE INDEX "ChatPresence_conversationId_userId_key" ON "ChatPresence"("conversationId", "userId");
CREATE INDEX "UserNotification_userId_readAt_createdAt_idx" ON "UserNotification"("userId", "readAt", "createdAt");
CREATE INDEX "PointsLedger_userId_createdAt_idx" ON "PointsLedger"("userId", "createdAt");
CREATE UNIQUE INDEX "Referral_inviteeId_key" ON "Referral"("inviteeId");
CREATE INDEX "Referral_inviterId_createdAt_idx" ON "Referral"("inviterId", "createdAt");

ALTER TABLE "Product" ADD CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BalanceEntry" ADD CONSTRAINT "BalanceEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierQuote" ADD CONSTRAINT "SupplierQuote_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SupplierQuote" ADD CONSTRAINT "SupplierQuote_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrderItem" ADD CONSTRAINT "PurchaseOrderItem_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrderItem" ADD CONSTRAINT "PurchaseOrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DeliveryRecord" ADD CONSTRAINT "DeliveryRecord_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TicketMessage" ADD CONSTRAINT "TicketMessage_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Review" ADD CONSTRAINT "Review_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Review" ADD CONSTRAINT "Review_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Review" ADD CONSTRAINT "Review_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Review" ADD CONSTRAINT "Review_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OrderEvent" ADD CONSTRAINT "OrderEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TopUpRequest" ADD CONSTRAINT "TopUpRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StaffProfile" ADD CONSTRAINT "StaffProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollRecord" ADD CONSTRAINT "PayrollRecord_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatPresence" ADD CONSTRAINT "ChatPresence_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PointsLedger" ADD CONSTRAINT "PointsLedger_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PointsLedger" ADD CONSTRAINT "PointsLedger_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_inviterId_fkey" FOREIGN KEY ("inviterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_inviteeId_fkey" FOREIGN KEY ("inviteeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
