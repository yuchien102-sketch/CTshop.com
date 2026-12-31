// 付款凍結（綁定訂單）、完成扣除、到期解綁、取消訂單
import { BadRequestException, ConflictException } from '@nestjs/common';

export const HOLD_HOURS = 24;
export const MAX_ROUND_OFF = 20;
/**
 * 無卡存款抹零（店主規則）：未滿百的零頭先用餘額折掉，能折完就不抹；
 * 餘額不夠時用光餘額，剩下的零頭在 20 元以內才抹掉。要存的金額不足 100 時不抹。
 */
export function roundDeposit(remaining: number, balance: number, requested: number) {
  const usable = Math.max(0, balance);
  const forced = Math.min(usable - requested, (remaining - requested) % 100);
  const offset = requested + Math.max(0, forced);
  const afterOffset = remaining - offset;
  const odd = afterOffset % 100;
  const discount = afterOffset >= 100 && odd <= MAX_ROUND_OFF ? odd : 0;
  return { offset, afterOffset, discount, depositAmount: afterOffset - discount };
}
const LOCKED = ['PURCHASING','SUPPLIER_PROCESSING','VERIFYING','WAITING_DELIVERY','DELIVERED','COMPLETED'];
const after = (hours: number) => new Date(Date.now() + hours * 3600000);
const total = (rows: any[]) => rows.reduce((n: number, r: any) => n + r.amount, 0);

export async function paymentTimeoutHours(db: any): Promise<number> {
  return (await db.shopSetting.findUnique({ where: { id: 'default' } }))?.paymentTimeoutHours ?? 5;
}
export async function walletOf(db: any, userId: string) {
  const balance = total(await db.balanceEntry.findMany({ where: { userId } }));
  return { balance, available: balance };
}
export async function addEntry(tx: any, order: any, type: string, amount: number, source: string) {
  const { balance } = await walletOf(tx, order.userId);
  await tx.balanceEntry.create({ data: { userId: order.userId, type, amount, balanceBefore: balance, balanceAfter: balance + amount, source, orderId: order.id } });
}
/** 後台內部紀錄：不動客人餘額、客人看不到；24 小時後或發貨後銷毀 */
export async function holdPayment(tx: any, order: any, amount: number) {
  await tx.orderHold.create({ data: { orderId: order.id, userId: order.userId, amount, expiresAt: after(HOLD_HOURS) } });
}
export async function clearHolds(tx: any, orderId: string) {
  await tx.orderHold.deleteMany({ where: { orderId } });
}
/** 取消與全額退款共用；用訂單事件記錄，同一張訂單只歸還一次 */
export async function restoreStockAndCoupon(tx: any, orderId: string) {
  if (await tx.orderEvent.count({ where: { orderId, type: 'STOCK_RESTORED' } })) return;
  for (const line of await tx.orderItem.findMany({ where: { orderId, productId: { not: null } } }))
    await tx.product.updateMany({ where: { id: line.productId, inventoryMode: 'FIXED' }, data: { stock: { increment: line.quantity } } });
  for (const used of await tx.couponRedemption.findMany({ where: { orderId } })) {
    await tx.coupon.update({ where: { id: used.couponId }, data: { usedCount: { decrement: 1 } } });
    await tx.couponRedemption.delete({ where: { id: used.id } });
  }
  await tx.orderEvent.create({ data: { orderId, type: 'STOCK_RESTORED', description: '庫存與優惠券已歸還' } });
}

export async function cancelOrder(tx: any, orderId: string, actorId: string | null, reason: string) {
  await tx.order.update({ where: { id: orderId }, data: { updatedAt: new Date() } });
  const order = await tx.order.findUnique({ where: { id: orderId } });
  if (order.status === 'CANCELLED') return order;
  if (LOCKED.includes(order.status) || await tx.deliveryRecord.count({ where: { orderId } })) throw new BadRequestException('訂單已開始處理或交付，不能取消');
  if (await tx.payment.count({ where: { orderId, status: 'REVIEWING' } })) throw new BadRequestException('有付款正在審核，請先審核再取消');
  if (order.paidAmount > 0 && await tx.refund.count({ where: { orderId, status: { not: 'REJECTED' } } })) throw new BadRequestException('此訂單有退款紀錄，請人工處理');
  if (order.paidAmount > 0) await addEntry(tx, order, 'REFUND', order.paidAmount, `訂單 ${order.orderNo} 取消退回餘額`);
  await clearHolds(tx, orderId);
  const claimed = await tx.order.updateMany({ where: { id: orderId, status: order.status }, data: { status: 'CANCELLED', paidAmount: 0 } });
  if (claimed.count !== 1) throw new ConflictException('訂單狀態已變更，請重新整理');
  await notifyOrder(tx, orderId, '訂單已關閉', reason);
  await restoreStockAndCoupon(tx, orderId);
  const restored = await tx.pointsLedger.aggregate({ where: { orderId, userId: order.userId, type: 'ORDER_REFUND_RESTORE' }, _sum: { amount: true } });
  const points = order.pointsUsed - (restored._sum.amount || 0);
  if (points > 0) {
    const member = await tx.user.findUnique({ where: { id: order.userId } });
    await tx.user.update({ where: { id: order.userId }, data: { points: { increment: points } } });
    await tx.pointsLedger.create({ data: { userId: order.userId, orderId, amount: points, balanceBefore: member.points, balanceAfter: member.points + points, type: 'ORDER_REFUND_RESTORE', source: `訂單 ${order.orderNo} 取消返還點數` } });
  }
  await tx.orderEvent.create({ data: { orderId, type: 'ORDER_CANCELLED', description: reason, actorId } });
  return tx.order.findUnique({ where: { id: orderId } });
}
export async function sweepOrders(db: any) {
  await cleanupOverdue(db, null, '超過付款期限，系統自動取消');
  await db.orderHold.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const shipped = await db.order.findMany({ where: { status: { in: ['DELIVERED','COMPLETED','CANCELLED'] } }, select: { id: true } });
  await db.orderHold.deleteMany({ where: { orderId: { in: shipped.map((o: any) => o.id) } } });
}
/** 只在後台按「清理」時執行：取消已過付款期限且完全沒付款的訂單 */
export async function cleanupOverdue(db: any, actorId: string | null, reason = '管理員清理逾期未付款訂單') {
  const overdue = await db.order.findMany({ where: { status: { in: ['PENDING_PAYMENT','OVERDUE'] }, manual: false, paymentDueAt: { lt: new Date() }, deletedAt: null }, select: { id: true } });
  let count = 0, skipped = 0;
  for (const { id } of overdue) {
    await db.$transaction(async (tx: any) => {
      const fresh = await tx.order.findUnique({ where: { id } });
      if (!['PENDING_PAYMENT','OVERDUE'].includes(fresh.status) || !(fresh.paymentDueAt < new Date())) return;
      // 已收到轉帳／存款或正在審核的訂單不自動取消；只用餘額付一部分的會取消並退回餘額
      if (await tx.payment.count({ where: { orderId: id, OR: [{ status: 'REVIEWING' }, { status: 'CONFIRMED', method: { not: 'BALANCE' } }] } })) return;
      await cancelOrder(tx, id, actorId, reason);
      count++;
    }).catch((e: any) => { skipped++; console.error('cleanup skipped', id, e.message); });
  }
  return { count, skipped };
}

/** 訂單重大變更時的站內通知 */
export async function notifyOrder(tx: any, orderId: string, title: string, detail = '') {
  const order = await tx.order.findUnique({ where: { id: orderId } });
  if (!order) return;
  await tx.userNotification.create({ data: { userId: order.userId, type: 'ORDER_UPDATE', title, body: `訂單 ${order.orderNo}${detail ? `：${detail}` : ''}`, targetUrl: '/account' } });
}
/** 機器人訂單付清後自動開一個聯絡工單（同一張訂單只開一次） */
export async function openBotTicket(tx: any, orderId: string, actorId: string) {
  await tx.order.updateMany({ where: { id: orderId }, data: { updatedAt: new Date() } });
  const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: { include: { product: true } } } });
  if (!order || order.manual || order.paidAmount < order.total || ['CANCELLED','REFUNDING'].includes(order.status)) return;
  if (!order.items.some((i: any) => i.product?.kind === 'BOT')) return;
  if (await tx.ticket.count({ where: { orderId, messages: { some: { body: { startsWith: '【開通】' } } } } })) return;
  await tx.ticket.create({ data: { ticketNo: `TK${Date.now()}${Math.floor(Math.random()*900+100)}`, userId: order.userId, orderId, messages: { create: { senderId: actorId, body: `【開通】訂單 ${order.orderNo}\n付款已確認，我們會在這裡協助你開通。` } } } });
  await tx.userNotification.create({ data: { userId: order.userId, type: 'ORDER_UPDATE', title: '開通工單已建立', body: `訂單 ${order.orderNo}：請到客服中心聯絡`, targetUrl: '/account/tickets' } });
}
