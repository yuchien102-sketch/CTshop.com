// 代肝／AWM子彈：付款確認後由客人填寫遊戲登入資料（加密保存）
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { seal, unseal } from './delivery';

const METHODS = ['Garena','Google','Facebook','LINE'];
const PAID = ['PAID','PURCHASING','SUPPLIER_PROCESSING','VERIFYING','WAITING_DELIVERY'];
const include = { items: { include: { product: true } } };
const needs = (order: any) => order.items.some((i: any) => ['BOOSTING','AWM'].includes(i.product?.kind));
const needsSlots = (order: any) => order.items.some((i: any) => i.product?.kind === 'AWM');
const editable = (order: any) => !order.manual && PAID.includes(order.status) && order.paidAmount >= order.total && needs(order);

export async function gameInfoList(db: any, userId: string) {
  const orders = await db.order.findMany({ where: { userId, deletedAt: null, manual: false, status: { in: PAID } }, include });
  const open = orders.filter(editable);
  const filled = new Set((await db.orderGameInfo.findMany({ where: { orderId: { in: open.map((o: any) => o.id) } }, select: { orderId: true } })).map((r: any) => r.orderId));
  return open.map((o: any) => ({ orderId: o.id, orderNo: o.orderNo, awm: needsSlots(o), filled: filled.has(o.id), items: o.items.map((i: any) => `${i.productName} × ${i.quantity}`) }));
}
export async function saveGameInfo(db: any, userId: string, orderId: string, body: any) {
  const order = await db.order.findFirst({ where: { id: orderId, userId, deletedAt: null }, include });
  if (!order) throw new NotFoundException('找不到訂單');
  if (!editable(order)) throw new BadRequestException('此訂單目前不需要或不能填寫資料');
  const text = (v: any, label: string) => { const s = String(v ?? '').trim(); if (!s || s.length > 200) throw new BadRequestException(`請填寫${label}（200 字以內）`); return s; };
  if (!METHODS.includes(body.loginMethod)) throw new BadRequestException('請選擇登入方式');
  if (typeof body.needVerify !== 'boolean') throw new BadRequestException('請選擇是否需要驗證');
  const data: any = { loginMethod: body.loginMethod, needVerify: body.needVerify, account: text(body.account, body.loginMethod === 'Google' ? '郵件' : '帳號'), password: text(body.password, '密碼'), gameName: text(body.gameName, '遊戲名稱') };
  if (needsSlots(order)) data.insuranceSlots = text(body.insuranceSlots, '保險格數');
  const sealed = seal(data);
  await db.orderGameInfo.upsert({ where: { orderId }, create: { orderId, sealed }, update: { sealed } });
  await db.orderEvent.create({ data: { orderId, type: 'GAME_INFO_SAVED', description: '客人已填寫遊戲登入資料', actorId: userId } });
  return { ok: true };
}
export async function readGameInfo(db: any, orderId: string) {
  const row = await db.orderGameInfo.findUnique({ where: { orderId } });
  return row ? unseal(row.sealed) : null;
}
/** 代肝／AWM 訂單：客人沒填遊戲資料前，不能開工或發貨 */
export async function assertGameInfo(db: any, orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, include });
  if (!order || order.manual || !needs(order)) return;
  if (!await db.orderGameInfo.findUnique({ where: { orderId } })) throw new BadRequestException('客人還沒填遊戲資料，請先提醒客人填寫');
}
