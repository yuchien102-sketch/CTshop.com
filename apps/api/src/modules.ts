import {
  BadRequestException, Body, CanActivate, ConflictException, Controller, Delete, ExecutionContext,
  ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Patch, ServiceUnavailableException,
  Post, Query, Req, UnauthorizedException, UseGuards
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PrismaService } from './prisma.service';
import { EmailService } from './email.service';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { drawDueRaffles } from './raffles';
import { notifySupplier, seal, unseal } from './delivery';
import { assertGameInfo, gameInfoList, readGameInfo, saveGameInfo } from './game-info';
import { addEntry, cancelOrder, cleanupOverdue, clearHolds, holdPayment, paymentTimeoutHours, sweepOrders, walletOf, restoreStockAndCoupon, notifyOrder, openBotTicket, roundDeposit, MAX_ROUND_OFF } from './order-funds';
import { isDiscordId, withAvatar } from './avatar';

const JWT_SECRET = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : randomBytes(48).toString('hex'));
const JWT_ISSUER = 'delta-mall-api';
/** 回傳給瀏覽器或寫進稽核紀錄前，一律拿掉密碼雜湊 */
const safeUser = <T extends Record<string, any>>(user: T) => { const { passwordHash, ...rest } = user; return rest; };
/** 付款憑證圖片：只收前端壓縮後的 JPEG */
function proofImage(value: unknown) {
  const v = String(value ?? '');
  if (v.length > 700_000 || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(v)) throw new BadRequestException('請附上付款圖片');
  return v;
}
/** 憑證連結只收 https，避免 javascript: 之類的連結讓後台人員點到 */
function proofLink(value: unknown) {
  const url = String(value ?? '').trim();
  if (!url) return null;
  if (url.length > 1000 || !/^https:\/\/[^\s]+$/i.test(url)) throw new BadRequestException('憑證連結必須是 https 網址');
  return url;
}
const JWT_AUDIENCE = 'delta-mall-web';

@Injectable()
class AuthGuard implements CanActivate {
  constructor(private jwt: JwtService, private db: PrismaService) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ') || header.length > 8192) throw new UnauthorizedException('請先登入');
    try {
      const payload = await this.jwt.verifyAsync(header.slice(7), { issuer: JWT_ISSUER, audience: JWT_AUDIENCE });
      const user = await this.db.user.findUnique({ where: { id: payload.sub } });
      if (!user || !user.isActive) throw new UnauthorizedException('帳號不可用');
      req.user = { id: user.id, role: user.role, email: user.email };
      return true;
    } catch { throw new UnauthorizedException('登入已失效，請重新登入'); }
  }
}

async function assertFeature(db: any, key: string, moduleId?: string, itemId?: string) {
  const rows = await db.featureSwitch.findMany({ where: { key } });
  const disabled = rows.find((x: any) => x.scope === 'GLOBAL' && !x.enabled)
    || (moduleId ? rows.find((x: any) => x.scope === 'MODULE' && x.scopeId === moduleId && !x.enabled) : null)
    || (itemId ? rows.find((x: any) => x.scope === 'ITEM' && x.scopeId === itemId && !x.enabled) : null);
  if (disabled) throw new ForbiddenException(`「${key}」功能目前已關閉`);
}

@Injectable()
class PermissionService {
  constructor(private db: PrismaService) {}
  async require(user: any, module: string, action: string) {
    if (user.role === 'OWNER') return;
    if (user.role !== 'STAFF') throw new ForbiddenException('沒有管理權限');
    const permission = await this.db.staffPermission.findUnique({ where: { userId_module_action: { userId: user.id, module, action } } });
    if (!permission?.allowed) throw new ForbiddenException('權限不足');
  }
}

@Controller('health')
class HealthController {
  @Get() health() { return { ok: true, service: 'delta-mall-api', mode: process.env.APP_MODE || 'development', payments: 'simulation-only' }; }
  @Get('live') live() { return { ok: true, status: 'live' }; }
  @Get('ready') async ready() {
    try { await this.db.$queryRaw`SELECT 1`; return { ok: true, status: 'ready', database: 'connected' }; }
    catch { throw new ServiceUnavailableException('資料庫目前無法使用'); }
  }
  constructor(private db: PrismaService) {}
}

@Controller('auth')
class AuthController {
  constructor(private db: PrismaService, private jwt: JwtService) {}
  @Post('register') async register(@Body() body: any) {
    await assertFeature(this.db, 'member.register', 'member');
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const displayName = String(body.displayName || '').trim();
    if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email)) throw new BadRequestException('Email 格式不正確');
    if (password.length < 10 || password.length > 128 || Buffer.byteLength(password, 'utf8') > 72) throw new BadRequestException('密碼須為 10 至 128 字元，且 UTF-8 長度不可超過 72 bytes');
    if (!displayName || displayName.length > 40) throw new BadRequestException('請輸入 1 至 40 字元的顯示名稱');
    if (await this.db.user.findUnique({ where: { email } })) throw new BadRequestException('此 Email 已註冊');
    const inviteCode = String(body.referralCode || '').trim().toUpperCase();
    let inviterId: string | null = null;
    if (inviteCode) {
      await assertFeature(this.db, 'marketing.referrals', 'marketing');
      const inviter = await this.db.user.findUnique({ where: { referralCode: inviteCode }, select: { id: true } });
      if (!inviter) throw new BadRequestException('推薦碼不存在');
      inviterId = inviter.id;
    }
    const referralCode = `DF${randomBytes(9).toString('hex').toUpperCase()}`;
    let user: any;
    try { user = await this.db.user.create({ data: { email, displayName, referralCode, passwordHash: await bcrypt.hash(password, 12) } }); }
    catch (error: any) { if (error?.code === 'P2002') throw new ConflictException('此 Email 已註冊，或資料重複，請重新嘗試'); throw error; }
    if (inviterId && inviterId !== user.id) await this.db.referral.create({ data: { code: inviteCode, inviterId, inviteeId: user.id } });
    return { message: '註冊成功', user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role } };
  }
  @Post('login') async login(@Body() body: any) {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254 || password.length < 1 || password.length > 128) throw new UnauthorizedException('Email 或密碼錯誤');
    const user = await this.db.user.findUnique({ where: { email } });
    if (!user?.passwordHash || !user.isActive || !(await bcrypt.compare(password, user.passwordHash))) throw new UnauthorizedException('Email 或密碼錯誤');
    const accessToken = await this.jwt.signAsync({ sub: user.id }, { issuer: JWT_ISSUER, audience: JWT_AUDIENCE });
    return { accessToken, user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role } };
  }
}

@Controller('me')
@UseGuards(AuthGuard)
class MeController {
  constructor(private db: PrismaService) {}
  @Get() async profile(@Req() req: any) {
    const user = await this.db.user.findUnique({ where: { id: req.user.id }, select: { id: true, email: true, displayName: true, role: true, tier: true, points: true, referralCode: true, createdAt: true, discordId: true } });
    const rows = user?.role === 'STAFF' ? await this.db.staffPermission.findMany({ where: { userId: req.user.id, allowed: true } }) : [];
    return { user: user && await withAvatar(user), permissions: rows.map((r: any) => `${r.module}.${r.action}`) };
  }
  @Get('balance') async balance(@Req() req: any) {
    const entries = await this.db.balanceEntry.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' } });
    const { available } = await walletOf(this.db, req.user.id);
    // 綁定中：已用在尚未付清（審核中／待付款／逾期）訂單的餘額
    const open = await this.db.order.findMany({ where: { userId: req.user.id, deletedAt: null, status: { in: ['PENDING_PAYMENT','PAYMENT_REVIEW','OVERDUE'] } }, select: { id: true } });
    const ids = new Set(open.map((o: any) => o.id));
    const locked = entries.filter((e: any) => e.type === 'ORDER_PAYMENT' && ids.has(e.orderId)).reduce((n: number, e: any) => n - e.amount, 0);
    return { balance: available, available, locked, entries };
  }
}

@Controller('products')
class ProductsController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list() { await assertFeature(this.db, 'store.frontend', 'store'); const products = await this.db.product.findMany({ where: { isPublished: true }, include: { category: true }, orderBy: { createdAt: 'desc' } }); const disabled = await this.db.featureSwitch.findMany({ where: { key: 'store.frontend', scope: 'ITEM', enabled: false, scopeId: { in: products.map((p: any) => p.id) } }, select: { scopeId: true } }); const blocked = new Set(disabled.map((x: any) => x.scopeId)); return products.filter((p: any) => !blocked.has(p.id)); }
  @Get('admin/all') @UseGuards(AuthGuard) async all(@Req() req: any) { await this.permissions.require(req.user, 'products', 'view'); return this.db.product.findMany({ orderBy: { updatedAt: 'desc' } }); }
  @Patch(':id/spec') @UseGuards(AuthGuard) async spec(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'products', 'edit');
    const data: any = {};
    if (body.kind !== undefined) { if (!['BOOSTING','COIN','BOT','AWM'].includes(body.kind)) throw new BadRequestException('商品類型不正確'); data.kind = body.kind; data.unitSize = body.kind === 'AWM' ? 100 : 1; }
    if (body.stock !== undefined) { const stock = Number(body.stock); if (!Number.isSafeInteger(stock) || stock < 0) throw new BadRequestException('份數格式錯誤'); data.stock = stock; }
    if (body.imageUrl !== undefined) { const u = body.imageUrl; if (u !== null && (typeof u !== 'string' || u.length > 400000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u))) throw new BadRequestException('圖片格式錯誤或太大'); data.imageUrl = u; }
    const saved = await this.db.product.update({ where: { id }, data });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'product.spec', targetType: 'Product', targetId: id, after: data.imageUrl === undefined ? data : { ...data, imageUrl: data.imageUrl ? '(已上傳)' : null } } });
    return saved;
  }
  @Get(':id') async detail(@Param('id') id: string) { await assertFeature(this.db, 'store.frontend', 'store'); const product = await this.db.product.findFirst({ where: { OR: [{ id }, { code: id }], isPublished: true }, include: { category: true, variants: { where: { isActive: true } } } }); if (!product) throw new NotFoundException('商品不存在或已下架'); await assertFeature(this.db, 'store.frontend', 'store', product.id); return product; }
  @Post() @UseGuards(AuthGuard) async create(@Req() req: any, @Body() body: any) {
    await this.permissions.require(req.user, 'products', 'create');
    const code = String(body.code || '').trim(); const name = String(body.name || '').trim();
    const price = Number(body.price); const stock = Number(body.stock ?? 0);
    if (!code || !name || !Number.isSafeInteger(price) || price < 0 || !Number.isSafeInteger(stock) || stock < 0) throw new BadRequestException('商品編號、名稱、價格或庫存格式錯誤');
    const kind = ['BOOSTING','COIN','BOT','AWM'].includes(body.kind) ? body.kind : 'COIN';
    const unitSize = Number(body.unitSize || (kind === 'AWM' ? 100 : 1));
    if (!Number.isSafeInteger(unitSize) || unitSize < 1) throw new BadRequestException('每份數量格式錯誤');
    const created = await this.db.product.create({ data: { kind, unitSize, code, name, description: body.description ? String(body.description) : null, price, originalPrice: body.originalPrice == null ? null : Number(body.originalPrice), stock, isPublished: Boolean(body.isPublished), stockDisplay: String(body.stockDisplay || 'IN_STOCK') } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'product.create', targetType: 'Product', targetId: created.id, after: created as any } });
    return created;
  }
  @Patch(':id') @UseGuards(AuthGuard) async update(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'products', 'edit');
    const exists = await this.db.product.findUnique({ where: { id } }); if (!exists) throw new NotFoundException('找不到商品');
    const data: any = {};
    for (const key of ['code','name','description','stockDisplay','stockCustomText','isPublished','automationMode','inventoryMode']) if (body[key] !== undefined) data[key] = body[key];
    for (const key of ['price','originalPrice','stock']) if (body[key] !== undefined) { const n = Number(body[key]); if (!Number.isSafeInteger(n) || n < 0) throw new BadRequestException(`${key} 格式錯誤`); data[key] = n; }
    const updated = await this.db.product.update({ where: { id }, data });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'product.update', targetType: 'Product', targetId: id, before: exists as any, after: updated as any } });
    return updated;
  }
  @Delete(':id') @UseGuards(AuthGuard) async remove(@Req() req: any, @Param('id') id: string) {
    await this.permissions.require(req.user, 'products', 'delete');
    const exists = await this.db.product.findUnique({ where: { id } }); if (!exists) throw new NotFoundException('找不到商品');
    const updated = await this.db.product.update({ where: { id }, data: { isPublished: false } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'product.unpublish', targetType: 'Product', targetId: id, before: exists as any, after: updated as any } });
    return updated;
  }
}

@Controller('admin/roles')
@UseGuards(AuthGuard)
class AdminRolesController {
  constructor(private db: PrismaService) {}
  @Get() async list(@Req() req: any) {
    if (req.user.role !== 'OWNER') throw new ForbiddenException('只有最高權限者可以管理身分');
    const row: any = await this.db.shopSetting.findUnique({ where: { id: 'default' } });
    return row?.staffRoles ?? [];
  }
  @Patch() async save(@Req() req: any, @Body() body: any) {
    if (req.user.role !== 'OWNER') throw new ForbiddenException('只有最高權限者可以管理身分');
    if (!Array.isArray(body.roles) || body.roles.length > 30) throw new BadRequestException('身分最多 30 個');
    const names = new Set<string>(), taken = new Set<string>();
    const roles = body.roles.map((x: any) => {
      const name = String(x?.name ?? '').trim().slice(0, 30);
      if (!name || names.has(name)) throw new BadRequestException('身分名稱不可空白或重複');
      names.add(name);
      const perms = [...new Set<string>((Array.isArray(x.perms) ? x.perms : []).map(String))];
      if (perms.some(p => !/^[a-z_]+\.[a-z_]+$/.test(p))) throw new BadRequestException('權限資料不正確');
      const members = [...new Set<string>((Array.isArray(x.members) ? x.members : []).map(String))];
      for (const id of members) { if (taken.has(id)) throw new BadRequestException('一位員工只能有一個身分'); taken.add(id); }
      return { name, perms, members };
    });
    return this.db.$transaction(async (tx: any) => {
      const staff = await tx.user.count({ where: { id: { in: [...taken] }, role: 'STAFF' } });
      if (staff !== taken.size) throw new BadRequestException('身分只能指派給員工');
      // 權限只由身分決定：先全部清掉再依身分重建，沒有身分的員工就沒有任何權限
      await tx.staffPermission.deleteMany({});
      const data = roles.flatMap((r: any) => r.members.flatMap((userId: string) => r.perms.map((p: string) => { const [module, action] = p.split('.'); return { userId, module, action, allowed: true }; })));
      if (data.length) await tx.staffPermission.createMany({ data });
      await tx.shopSetting.upsert({ where: { id: 'default' }, create: { id: 'default', staffRoles: roles }, update: { staffRoles: roles } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'staff.roles.save', targetType: 'ShopSetting', targetId: 'default', after: roles } });
      return roles;
    });
  }
}

@Controller('admin/features')
@UseGuards(AuthGuard)
class FeaturesController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'settings', 'features_view'); return this.db.featureSwitch.findMany({ orderBy: [{ scope: 'asc' }, { key: 'asc' }] }); }
  @Patch() async set(@Req() req: any, @Body() body: any) {
    await this.permissions.require(req.user, 'settings', 'features_edit');
    if (!body.key || !['GLOBAL','MODULE','ITEM'].includes(body.scope) || typeof body.enabled !== 'boolean' || (body.scope !== 'GLOBAL' && !String(body.scopeId || '').trim())) throw new BadRequestException('功能開關設定不正確');
    const feature = await this.db.featureSwitch.upsert({ where: { key_scope_scopeId: { key: String(body.key), scope: body.scope, scopeId: body.scopeId || '' } }, create: { key: String(body.key), scope: body.scope, scopeId: body.scopeId || '', enabled: body.enabled, updatedBy: req.user.id, reason: body.reason || null }, update: { enabled: body.enabled, updatedBy: req.user.id, reason: body.reason || null } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'feature.switch.update', targetType: 'FeatureSwitch', targetId: feature.id, after: feature as any, reason: body.reason || null } });
    return feature;
  }
}


@Controller('orders')
@UseGuards(AuthGuard)
class OrdersController {
  constructor(private db: PrismaService) {}
  @Post() async create(@Req() req: any, @Body() body: any) {
    await assertFeature(this.db, 'store.frontend', 'store');
    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length || items.length > 30) throw new BadRequestException('訂單商品數量不正確');
    const normalized = items.map((x: any) => ({ productId: String(x.productId || ''), quantity: Number(x.quantity) }));
    if (normalized.some((x: any) => !x.productId || !Number.isSafeInteger(x.quantity) || x.quantity < 1 || x.quantity > 99)) throw new BadRequestException('商品或數量格式錯誤');
    if (body.manual === true) throw new BadRequestException('純人工請直接開客服工單');
    return this.db.$transaction(async (tx: any) => {
      await tx.user.update({ where: { id: req.user.id }, data: { updatedAt: new Date() } });
      if (await tx.order.count({ where: { userId: req.user.id, deletedAt: null, status: { notIn: ['DELIVERED','COMPLETED','CANCELLED','REFUNDING'] } } }) >= 3) throw new BadRequestException('同時最多 3 張進行中的訂單，請等訂單完成或聯絡客服取消');
      const rows: any[] = []; let subtotal = 0;
      for (const item of normalized) {
        const product = await tx.product.findFirst({ where: { OR: [{ id: item.productId }, { code: item.productId }], isPublished: true } });
        if (!product) throw new BadRequestException('商品不存在或已下架');
        await assertFeature(tx, 'store.frontend', 'store', product.id);
        if (product.inventoryMode === 'FIXED' && product.stock < item.quantity) throw new BadRequestException(`「${product.name}」庫存不足`);
        const totalPrice = product.price * item.quantity;
        if (!Number.isSafeInteger(totalPrice)) throw new BadRequestException('訂單金額超出範圍');
        subtotal += totalPrice;
        rows.push({ productId: product.id, productName: product.unitSize > 1 ? `${product.name}（每份 ${product.unitSize}）` : product.name, quantity: item.quantity, unitPrice: product.price, totalPrice });
        if (product.inventoryMode === 'FIXED') {
          const changed = await tx.product.updateMany({ where: { id: product.id, stock: { gte: item.quantity } }, data: { stock: { decrement: item.quantity } } });
          if (changed.count !== 1) throw new BadRequestException(`「${product.name}」庫存不足`);
        }
      }
      if (!Number.isSafeInteger(subtotal) || subtotal <= 0) throw new BadRequestException('訂單金額不正確');
      let discountAmount = 0, couponDiscountAmount = 0; let coupon: any = null;
      if (body.couponCode) {
        await assertFeature(this.db, 'marketing.promotions', 'marketing');
        const code = String(body.couponCode).trim().toUpperCase();
        coupon = await tx.coupon.findUnique({ where: { code } });
        if (coupon) await assertFeature(tx, 'marketing.promotions', 'marketing', coupon.id);
        if (!coupon || !coupon.isActive || (coupon.expiresAt && coupon.expiresAt < new Date()) || (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit)) throw new BadRequestException('優惠券不可使用');
        await tx.user.update({ where: { id: req.user.id }, data: { updatedAt: new Date() } });
        if (coupon.perUserOnce && await tx.couponRedemption.count({ where: { couponId: coupon.id, userId: req.user.id } })) throw new BadRequestException('此優惠券每位會員限用一次');
        couponDiscountAmount = coupon.type === 'PERCENT' ? Math.floor(subtotal * coupon.value / 100) : Math.min(subtotal, coupon.value);
        discountAmount = couponDiscountAmount;
      }
      let pointsUsed = 0, pointsDiscount = 0, pointsLedgerId: string | null = null;
      const requestedPoints = Number(body.pointsToUse || 0);
      if (!Number.isSafeInteger(requestedPoints) || requestedPoints < 0) throw new BadRequestException('點數折抵數量不正確');
      if (requestedPoints > 0) {
        await tx.user.update({ where: { id: req.user.id }, data: { updatedAt: new Date() } });
        const [settings, member] = await Promise.all([tx.loyaltySetting.findUnique({ where: { id: 'default' } }), tx.user.findUnique({ where: { id: req.user.id }, select: { points: true } })]);
        const pointValue = Math.max(1, settings?.pointRedeemValue || 1), maxPercent = Math.min(100, Math.max(0, settings?.maxRedeemPercent ?? 30));
        if (!member || requestedPoints > member.points) throw new BadRequestException('可用點數不足');
        pointsDiscount = Math.min(requestedPoints * pointValue, Math.floor(subtotal * maxPercent / 100), subtotal - discountAmount);
        pointsUsed = Math.ceil(pointsDiscount / pointValue);
        if (pointsUsed < 1) throw new BadRequestException('目前訂單不符合點數折抵條件');
        const beforePoints = member.points, afterPoints = beforePoints - pointsUsed;
        await tx.user.update({ where: { id: req.user.id }, data: { points: { decrement: pointsUsed } } });
        const pointsEntry = await tx.pointsLedger.create({ data: { userId: req.user.id, amount: -pointsUsed, balanceBefore: beforePoints, balanceAfter: afterPoints, type: 'ORDER_REDEEM', source: '建立訂單點數折抵' } });
        pointsLedgerId = pointsEntry.id;
        discountAmount += pointsDiscount;
      }
      const orderNo = `DF${Date.now()}${Math.floor(Math.random() * 900 + 100)}`;
      const dueAt = new Date(Date.now() + await paymentTimeoutHours(tx) * 3600000);
      const order = await tx.order.create({ data: { manual: body.manual === true, orderNo, userId: req.user.id, subtotal, discountAmount, pointsUsed, pointsDiscount, total: subtotal - discountAmount, ...(subtotal === discountAmount && body.manual !== true ? { status: 'PAID' as const } : {}), paymentDueAt: body.manual === true ? null : dueAt, expectedPaymentAt: body.manual === true ? null : dueAt, items: { create: rows }, events: { create: { type: 'ORDER_CREATED', description: '會員建立訂單' } } }, include: { items: true } });
      if (pointsLedgerId) await tx.pointsLedger.update({ where: { id: pointsLedgerId }, data: { orderId: order.id, source: `訂單 ${order.orderNo} 點數折抵` } });
      if (coupon) {
        await tx.couponRedemption.create({ data: { couponId: coupon.id, userId: req.user.id, orderId: order.id, discountAmount: couponDiscountAmount } });
        const usedUpdate = coupon.usageLimit === null ? await tx.coupon.updateMany({ where: { id: coupon.id, isActive: true }, data: { usedCount: { increment: 1 } } }) : await tx.coupon.updateMany({ where: { id: coupon.id, isActive: true, usedCount: { lt: coupon.usageLimit } }, data: { usedCount: { increment: 1 } } });
        if (usedUpdate.count !== 1) throw new BadRequestException('優惠券使用次數已達上限');
      }
      if (order.manual) await tx.ticket.create({ data: { ticketNo: `TK${Date.now()}${Math.floor(Math.random()*900+100)}`, userId: req.user.id, orderId: order.id, messages: { create: { senderId: req.user.id, body: `【純人工】訂單 ${order.orderNo}\n${rows.map((r: any) => `${r.productName} × ${r.quantity}`).join('、')}\n應付 ${order.total} 元` } } } });
      return order;
    });
  }
  @Get() async list(@Req() req: any) { return this.db.order.findMany({ where: { userId: req.user.id, deletedAt: null }, include: { items: true, payments: true, deliveries: { select: { id: true } } }, orderBy: { createdAt: 'desc' } }); }
  @Get('pay-info') async payInfo() { const { paymentTimeoutHours, ...info } = await shopSettings(this.db); return info; }
  @Get('game-info') async myGameInfo(@Req() req: any) { return gameInfoList(this.db, req.user.id); }
  @Post(':id/game-info') async saveGame(@Req() req: any, @Param('id') id: string, @Body() body: any) { return saveGameInfo(this.db, req.user.id, id, body); }
  @Get(':id/delivery-info') async deliveryInfo(@Req() req: any, @Param('id') id: string) {
    const order = await this.db.order.findFirst({ where: { id, userId: req.user.id, deletedAt: null, status: { in: ['DELIVERED','COMPLETED'] } } });
    if (!order) throw new NotFoundException('目前沒有發貨內容');
    const rows = await this.db.deliveryRecord.findMany({ where: { orderId: id }, orderBy: { createdAt: 'desc' } });
    return rows.filter((r: any) => r.payload?.sealed).map((r: any) => unseal(r.payload.sealed));
  }
  @Get(':id') async detail(@Req() req: any, @Param('id') id: string) {
    const order = await this.db.order.findFirst({ where: { id, userId: req.user.id, deletedAt: null }, include: { items: true, payments: true, events: { orderBy: { createdAt: 'asc' } } } });
    if (!order) throw new NotFoundException('找不到訂單'); return order;
  }
  @Post(':id/payments') async submitPayment(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    if (await this.db.order.count({ where: { id, userId: req.user.id, manual: true } })) throw new BadRequestException('純人工訂單請在客服工單處理');
    const method = String(body.method || '');
    if (method === 'BANK_TRANSFER') await assertFeature(this.db, 'payment.bank', 'payment');
    if (method === 'CASH_DEPOSIT') await assertFeature(this.db, 'payment.cash_deposit', 'payment');
    if (!['BANK_TRANSFER','CASH_DEPOSIT','BALANCE'].includes(method)) throw new BadRequestException('付款方式不正確');
    const amount = Number(body.amount); if (!Number.isSafeInteger(amount) || amount <= 0) throw new BadRequestException('付款金額必須是正整數');
    const proofUrl = method === 'BALANCE' ? null : proofImage(body.proofUrl);
    const result: any = await this.db.$transaction(async (tx: any) => {
      await tx.order.updateMany({ where: { id, userId: req.user.id }, data: { updatedAt: new Date() } });
      const order = await tx.order.findFirst({ where: { id, userId: req.user.id, deletedAt: null } });
      if (!order) throw new NotFoundException('找不到訂單');
      if (['COMPLETED','CANCELLED','REFUNDING'].includes(order.status)) throw new BadRequestException('此訂單目前不能提交付款');
      if (await tx.payment.count({ where: { orderId: id, status: 'REVIEWING' } })) throw new BadRequestException('已有付款申請正在審核，請等審核完成');
      if (amount > order.total - order.paidAmount) throw new BadRequestException('付款金額不可超過訂單未付金額');
      const offset = method === 'BANK_TRANSFER' ? Number(body.balanceOffset || 0) : 0;
      if (!Number.isSafeInteger(offset) || offset < 0 || amount + offset > order.total - order.paidAmount) throw new BadRequestException('餘額折抵金額不正確');
      if (offset > 0) {
        // 與這次轉帳申請一起扣住，綁定本訂單；取消訂單時退回
        await tx.user.update({ where: { id: req.user.id }, data: { updatedAt: new Date() } });
        if ((await walletOf(tx, req.user.id)).available < offset) throw new BadRequestException('會員可用餘額不足');
        await addEntry(tx, order, 'ORDER_PAYMENT', -offset, `訂單 ${order.orderNo} 轉帳付款使用餘額`);
        await holdPayment(tx, order, offset);
        await tx.payment.create({ data: { orderId: id, method: 'BALANCE', amount: offset, status: 'CONFIRMED', reviewedBy: req.user.id, paidAt: new Date() } });
        await tx.order.update({ where: { id }, data: { paidAmount: { increment: offset } } });
      }
      if (method === 'BALANCE') {
        await tx.user.update({ where: { id: req.user.id }, data: { updatedAt: new Date() } });
        const before = (await walletOf(tx, req.user.id)).available;
        if (before < amount) throw new BadRequestException('會員可用餘額不足');
        const after = before - amount;
        await addEntry(tx, order, 'ORDER_PAYMENT', -amount, `訂單 ${order.orderNo} 餘額付款`);
        await holdPayment(tx, order, amount);
        const paidAmount = order.paidAmount + amount;
        const status = paidAmount >= order.total ? 'PAID' : 'PENDING_PAYMENT';
        const payment = await tx.payment.create({ data: { orderId: id, method, amount, status: 'CONFIRMED', reviewedBy: req.user.id, paidAt: new Date() } });
        const paidOrder = await tx.order.update({ where: { id }, data: { paidAmount, status } });
        await tx.orderEvent.create({ data: { orderId: id, type: 'BALANCE_PAYMENT', description: `會員使用餘額付款 ${amount} 元`, metadata: { paymentId: payment.id, balanceBefore: before, balanceAfter: after } } });
        return { payment, balance: after, message: '餘額付款已完成。' };
      }
      const payment = await tx.payment.create({ data: { orderId: id, method, amount, proofUrl, status: 'REVIEWING' } });
      await tx.order.update({ where: { id }, data: { status: 'PAYMENT_REVIEW' } });
      await tx.orderEvent.create({ data: { orderId: id, type: 'PAYMENT_SUBMITTED', description: `會員提交付款申請，金額 ${amount} 元，等待人工核實`, metadata: { paymentId: payment.id, method } } });
      return { payment, message: '付款申請已送出；憑證不代表已收款，須由管理人員核實。' };
    });
    if (method !== 'BALANCE') notifyStaff(`新的付款申請 NT$ ${amount}｜${req.user.email}，請到後台「付款審核」`);
    await this.db.$transaction((tx: any) => openBotTicket(tx, id, req.user.id)).catch((e: any) => console.error('bot ticket failed', e.message));
    return result;
  }
}


@Controller('topups')
@UseGuards(AuthGuard)
class TopUpsController {
  constructor(private db: PrismaService) {}
  @Post() async create(@Req() req: any, @Body() body: any) {
    const amount = Number(body.amount), method = String(body.method || 'BANK_TRANSFER');
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000000) throw new BadRequestException('充值金額須為 1 至 1,000,000 元');
    if (method === 'BANK_TRANSFER') await assertFeature(this.db, 'payment.bank', 'payment');
    if (method === 'CASH_DEPOSIT') await assertFeature(this.db, 'payment.cash_deposit', 'payment');
    if (!['BANK_TRANSFER','CASH_DEPOSIT'].includes(method)) throw new BadRequestException('充值方式不正確');
    const requestNo = `TU${Date.now()}${Math.floor(Math.random()*900+100)}`;
    const proofUrl = proofLink(body.proofUrl);
    return this.db.$transaction(async (tx: any) => {
      await tx.user.update({ where: { id: req.user.id }, data: { updatedAt: new Date() } });
      if (await tx.topUpRequest.count({ where: { userId: req.user.id, status: 'REVIEWING' } }) >= 3) throw new BadRequestException('已有 3 筆充值在審核中，請等審核完成');
      return tx.topUpRequest.create({ data: { requestNo, userId: req.user.id, amount, method, proofUrl } });
    });
  }
  @Get() list(@Req() req: any) { return this.db.topUpRequest.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' } }); }
}

@Controller('orders')
@UseGuards(AuthGuard)
class OrderLifecycleController {
  constructor(private db: PrismaService) {}
  @Post(':id/cash-deposit-quote') async cashDepositQuote(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await assertFeature(this.db, 'payment.cash_deposit', 'payment');
    const order = await this.db.order.findFirst({ where: { id, userId: req.user.id, deletedAt: null } });
    if (!order) throw new NotFoundException('找不到訂單');
    const balance = (await walletOf(this.db, req.user.id)).available;
    const remaining = order.total - order.paidAmount;
    const requested = Number(body.balanceOffset || 0);
    if (!Number.isSafeInteger(requested) || requested < 0 || requested > balance || requested > remaining) throw new BadRequestException('餘額折抵超過可用範圍');
    const r = roundDeposit(remaining, balance, requested);
    return { orderTotal: order.total, remaining, availableBalance: balance, balanceOffset: r.offset, afterOffset: r.afterOffset, depositAmount: r.depositAmount, discount: r.discount, maxRoundOff: MAX_ROUND_OFF };
  }
  @Post(':id/cash-deposit-submit') async cashDepositSubmit(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    if (await this.db.order.count({ where: { id, userId: req.user.id, manual: true } })) throw new BadRequestException('純人工訂單請在客服工單處理');
    await assertFeature(this.db, 'payment.cash_deposit', 'payment');
    const requestedOffset = Number(body.balanceOffset || 0);
    if (!Number.isSafeInteger(requestedOffset) || requestedOffset < 0) throw new BadRequestException('餘額折抵金額不正確');
    const result: any = await this.db.$transaction(async (tx: any) => {
      await tx.order.updateMany({ where: { id, userId: req.user.id }, data: { updatedAt: new Date() } });
      const order = await tx.order.findFirst({ where: { id, userId: req.user.id, deletedAt: null } });
      if (!order || !['PENDING_PAYMENT','OVERDUE'].includes(order.status)) throw new BadRequestException('此訂單目前不能使用無卡存款');
      const pending = await tx.payment.count({ where: { orderId: id, status: 'REVIEWING' } });
      if (pending) throw new BadRequestException('已有付款申請正在審核');
      const remaining = order.total - order.paidAmount;
      await tx.user.update({ where: { id: req.user.id }, data: { updatedAt: new Date() } });
      const balance = (await walletOf(tx, req.user.id)).available;
      if (requestedOffset > balance || requestedOffset > remaining) throw new BadRequestException('餘額折抵超過可用範圍');
      const { offset, discount, depositAmount } = roundDeposit(remaining, balance, requestedOffset);
      const proofUrl = depositAmount > 0 ? proofImage(body.proofUrl) : null;
      if (offset > 0) { await addEntry(tx, order, 'ORDER_PAYMENT', -offset, `訂單 ${order.orderNo} 無卡存款餘額折抵`); await holdPayment(tx, order, offset); }
      const nextTotal = order.total - discount;
      const nextPaid = order.paidAmount + offset;
      let payment: any = null;
      if (depositAmount > 0) payment = await tx.payment.create({ data: { orderId: id, method: 'CASH_DEPOSIT', amount: depositAmount, proofUrl, status: 'REVIEWING' } });
      else if (offset > 0) payment = await tx.payment.create({ data: { orderId: id, method: 'BALANCE', amount: offset, status: 'CONFIRMED', reviewedBy: req.user.id, paidAt: new Date() } });
      const status = nextPaid >= nextTotal ? 'PAID' : (depositAmount > 0 ? 'PAYMENT_REVIEW' : 'PENDING_PAYMENT');
      const updatedOrder = await tx.order.update({ where: { id }, data: { total: nextTotal, paidAmount: nextPaid, discountAmount: { increment: discount }, status } });
      await tx.orderEvent.create({ data: { orderId: id, type: 'CASH_DEPOSIT_SUBMITTED', description: `無卡存款：餘額折抵 ${offset} 元、存款 ${depositAmount} 元、抹零 ${discount} 元`, metadata: { balanceOffset: offset, depositAmount, discount } } });
      return { payment, balanceOffset: offset, depositAmount, discount, payableTotal: nextTotal, paidAmount: nextPaid, status, message: '已建立無卡存款申請；存款金額須由管理人員核實。' };
    });
    if (result.depositAmount > 0) notifyStaff(`新的無卡存款申請 NT$ ${result.depositAmount}｜${req.user.email}，請到後台「付款審核」`);
    await this.db.$transaction((tx: any) => openBotTicket(tx, id, req.user.id)).catch((e: any) => console.error('bot ticket failed', e.message));
    return result;
  }
  @Post(':id/extend') async extend(@Req() req: any, @Param('id') id: string) {
    return this.db.$transaction(async (tx: any) => {
      await tx.order.updateMany({ where: { id, userId: req.user.id }, data: { updatedAt: new Date() } });
      const order = await tx.order.findFirst({ where: { id, userId: req.user.id, deletedAt: null } });
      if (!order) throw new NotFoundException('找不到訂單');
      if (!['PENDING_PAYMENT','PAYMENT_REVIEW','OVERDUE'].includes(order.status) || order.paidAmount >= order.total) throw new BadRequestException('此訂單不能延長付款期限');
      if (order.extendedCount >= 2) throw new BadRequestException('每筆訂單最多延長兩次');
      const base = order.paymentDueAt && order.paymentDueAt > new Date() ? order.paymentDueAt : new Date();
      const hours = (await tx.shopSetting.findUnique({ where: { id: 'default' } }))?.extendHours ?? 5;
      const due = new Date(base.getTime() + hours*3600000);
      const updated = await tx.order.update({ where: { id }, data: { paymentDueAt: due, expectedPaymentAt: due, extendedCount: { increment: 1 }, status: order.status === 'PAYMENT_REVIEW' ? 'PAYMENT_REVIEW' : 'PENDING_PAYMENT' } });
      await tx.orderEvent.create({ data: { orderId: id, type: 'PAYMENT_DEADLINE_EXTENDED', description: `會員延長付款期限至 ${due.toISOString()}`, actorId: req.user.id } });
      return updated;
    });
  }
  @Post(':id/refunds') async requestRefund(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    const amount = Number(body.amount), reason = String(body.reason || '').trim();
    if (!Number.isSafeInteger(amount) || amount <= 0 || !reason || reason.length > 500) throw new BadRequestException('退款金額或原因不正確');
    const result: any = await this.db.$transaction(async (tx: any) => {
      await tx.order.updateMany({ where: { id, userId: req.user.id }, data: { updatedAt: new Date() } });
      const order = await tx.order.findFirst({ where: { id, userId: req.user.id, deletedAt: null } });
      if (!order) throw new NotFoundException('找不到訂單');
      const boosting = (await tx.orderItem.findMany({ where: { orderId: id }, include: { product: true } })).some((i: any) => i.product?.kind === 'BOOSTING');
      if (boosting && (['DELIVERED','COMPLETED'].includes(order.status) || await tx.orderEvent.count({ where: { orderId: id, type: 'BOOSTING_STARTED' } }))) throw new BadRequestException('代肝已經開始，無法退款');
      const already = await tx.refund.aggregate({ where: { orderId: id, status: 'REVIEWING' }, _sum: { amount: true } });
      const remaining = order.paidAmount - (already._sum.amount || 0);
      if (amount > remaining) throw new BadRequestException('退款金額超過可申請上限');
      const refundNo = `RF${Date.now()}${Math.floor(Math.random()*900+100)}`;
      const refund = await tx.refund.create({ data: { refundNo, orderId: id, amount, reason, method: 'BALANCE' } });
      await tx.orderEvent.create({ data: { orderId: id, type: 'REFUND_REQUESTED', description: `會員申請退款 ${amount} 元：${reason}` } });
      return refund;
    });
    notifyStaff(`有人申請退款 NT$ ${amount}｜${req.user.email}｜原因：${reason}\n請到後台「退款審核」處理`);
    return result;
  }
}

@Controller('admin/topups')
@UseGuards(AuthGuard)
class AdminTopUpsController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'finance', 'topups_view'); return this.db.topUpRequest.findMany({ include: { user: { select: { id: true, email: true, displayName: true } } }, orderBy: { createdAt: 'desc' } }); }
  @Patch(':id/review') async review(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'finance', 'topups_review');
    if (!['APPROVED','REJECTED'].includes(body.status)) throw new BadRequestException('審核狀態不正確');
    return this.db.$transaction(async (tx: any) => {
      const item = await tx.topUpRequest.findUnique({ where: { id } });
      if (!item || item.status !== 'REVIEWING') throw new BadRequestException('找不到待審核充值，或已處理');
      const claimed = await tx.topUpRequest.updateMany({ where: { id, status: 'REVIEWING' }, data: { status: body.status, reviewedBy: req.user.id, reviewNote: body.note ? String(body.note).slice(0,500) : null, reviewedAt: new Date() } });
      if (claimed.count !== 1) throw new ConflictException('充值申請已被其他管理員處理');
      let entry: any = null;
      if (body.status === 'APPROVED') {
        await tx.user.update({ where: { id: item.userId }, data: { updatedAt: new Date() } });
        const entries = await tx.balanceEntry.findMany({ where: { userId: item.userId } });
        const before = entries.reduce((n: number, e: any) => n + e.amount, 0), after = before + item.amount;
        entry = await tx.balanceEntry.create({ data: { userId: item.userId, type: 'TOPUP', amount: item.amount, balanceBefore: before, balanceAfter: after, source: `充值申請 ${item.requestNo}` } });
      }
      const updated = await tx.topUpRequest.update({ where: { id }, data: { balanceEntryId: entry?.id || null } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'topup.review', targetType: 'TopUpRequest', targetId: id, after: { status: body.status, amount: item.amount }, reason: body.note || null } });
      return { request: updated, balanceEntry: entry };
    });
  }
}

@Controller('admin/refunds')
@UseGuards(AuthGuard)
class AdminRefundsController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'payments', 'refunds_view'); return this.db.refund.findMany({ include: { order: { include: { user: { select: { email: true, displayName: true } } } } }, orderBy: { createdAt: 'desc' } }); }
  @Patch(':id/review') async review(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'payments', 'refunds_review');
    if (!['APPROVED','REJECTED'].includes(body.status)) throw new BadRequestException('審核狀態不正確');
    return this.db.$transaction(async (tx: any) => {
      const refund = await tx.refund.findUnique({ where: { id } });
      if (!refund || refund.status !== 'REVIEWING') throw new BadRequestException('退款不存在或已處理');
      const claimed = await tx.refund.updateMany({ where: { id, status: 'REVIEWING' }, data: { status: body.status, reviewedBy: req.user.id, reviewNote: body.note ? String(body.note).slice(0,500) : null, reviewedAt: new Date() } });
      if (claimed.count !== 1) throw new ConflictException('退款已被其他管理員處理');
      await tx.order.update({ where: { id: refund.orderId }, data: { updatedAt: new Date() } });
      const order = await tx.order.findUnique({ where: { id: refund.orderId } });
      if (!order) throw new NotFoundException('找不到訂單');
      await notifyOrder(tx, refund.orderId, body.status === 'APPROVED' ? '退款已通過' : '退款未通過', body.status === 'APPROVED' ? `NT$ ${refund.amount}` : String(body.note || '').slice(0, 200));
      if (body.status === 'APPROVED') {
        const remainingRefundable = Math.max(0, order.paidAmount);
        if (refund.amount > remainingRefundable) throw new BadRequestException('退款金額超過目前可退款金額');
        const deducted = await tx.order.updateMany({ where: { id: order.id, paidAmount: { gte: refund.amount } }, data: { paidAmount: { decrement: refund.amount }, status: 'REFUNDING' } });
        if (deducted.count !== 1) throw new ConflictException('訂單可退款金額已變更，請重新整理');
        // 全額退款（累計退款達訂單金額）才歸還庫存與優惠券
        const approved = await tx.refund.aggregate({ where: { orderId: order.id, status: 'APPROVED' }, _sum: { amount: true } });
        if (order.paidAmount - refund.amount === 0 && (approved._sum.amount || 0) >= order.total) await restoreStockAndCoupon(tx, order.id);
        await tx.user.update({ where: { id: order.userId }, data: { updatedAt: new Date() } });
        const credit = refund.amount;
        const before = (await walletOf(tx, order.userId)).balance, after = before + credit;
        if (credit > 0) await tx.balanceEntry.create({ data: { userId: order.userId, type: 'REFUND', amount: credit, balanceBefore: before, balanceAfter: after, source: `訂單 ${order.orderNo} 退款 ${refund.refundNo}`, orderId: order.id } });
        if (order.pointsUsed > 0) {
          const priorRestores = await tx.pointsLedger.aggregate({ where: { userId: order.userId, orderId: order.id, type: 'ORDER_REFUND_RESTORE' }, _sum: { amount: true } });
          const remainingPoints = Math.max(0, order.pointsUsed - (priorRestores._sum.amount || 0));
          const restorePoints = Math.min(remainingPoints, refund.amount >= order.paidAmount ? remainingPoints : Math.floor(order.pointsUsed * refund.amount / Math.max(1, order.total)));
          if (restorePoints > 0) {
            const member = await tx.user.findUnique({ where: { id: order.userId }, select: { points: true } });
            const beforePoints = member?.points || 0, afterPoints = beforePoints + restorePoints;
            await tx.user.update({ where: { id: order.userId }, data: { points: { increment: restorePoints } } });
            await tx.pointsLedger.create({ data: { userId: order.userId, amount: restorePoints, balanceBefore: beforePoints, balanceAfter: afterPoints, type: 'ORDER_REFUND_RESTORE', source: `訂單 ${order.orderNo} 退款返還點數`, orderId: order.id } });
          }
        }
        if (refund.amount >= order.paidAmount) {
          const priorReversals = await tx.pointsLedger.count({ where: { orderId: order.id, type: 'ORDER_REFUND_REVERSE' } });
          if (!priorReversals) {
            const earnedEntries = await tx.pointsLedger.findMany({ where: { orderId: order.id, type: { in: ['ORDER_EARN','REFERRAL_INVITER','REFERRAL_INVITEE'] }, amount: { gt: 0 } } });
            for (const original of earnedEntries) {
              const member = await tx.user.findUnique({ where: { id: original.userId }, select: { points: true } });
              if (!member) continue;
              const beforePoints = member.points, afterPoints = beforePoints - original.amount;
              await tx.user.update({ where: { id: original.userId }, data: { points: { decrement: original.amount } } });
              await tx.pointsLedger.create({ data: { userId: original.userId, amount: -original.amount, balanceBefore: beforePoints, balanceAfter: afterPoints, type: 'ORDER_REFUND_REVERSE', source: `訂單 ${order.orderNo} 全額退款撤回點數獎勵`, orderId: order.id } });
            }
          }
        }
        const refundedOrder = await tx.order.findUnique({ where: { id: order.id } });
        const loyaltySettings = await tx.loyaltySetting.findUnique({ where: { id: 'default' } });
        const memberProfile = await tx.user.findUnique({ where: { id: order.userId }, select: { tierManuallySet: true } });
        if (loyaltySettings?.autoUpgrade !== false && !memberProfile?.tierManuallySet) {
          const spend = await tx.order.aggregate({ where: { userId: order.userId, status: { notIn: ['CANCELLED'] } }, _sum: { paidAmount: true } });
          const total = spend._sum.paidAmount || 0;
          const tier = total >= (loyaltySettings?.diamondSpend ?? 20000) ? 'DIAMOND' : total >= (loyaltySettings?.goldSpend ?? 5000) ? 'GOLD' : total >= (loyaltySettings?.silverSpend ?? 1000) ? 'SILVER' : 'NORMAL';
          await tx.user.update({ where: { id: order.userId }, data: { tier } });
        }
      }
      const updated = await tx.refund.findUnique({ where: { id } });
      await tx.orderEvent.create({ data: { orderId: order.id, type: `REFUND_${body.status}`, description: `退款${body.status === 'APPROVED' ? '核准並退回會員餘額' : '退回'} ${refund.amount} 元`, actorId: req.user.id } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'refund.review', targetType: 'Refund', targetId: id, after: { status: body.status }, reason: body.note || null } });
      return updated;
    });
  }
}

@Controller('admin/orders')
@UseGuards(AuthGuard)
class AdminOrderDeadlineController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Post(':id/extend') async extend(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'orders', 'edit');
    const hours = Number(body.hours ?? 24), reason = String(body.reason || '管理員延長付款期限').slice(0,500);
    if (!Number.isSafeInteger(hours) || hours < 1 || hours > 168) throw new BadRequestException('延長時數須為 1 至 168 小時');
    return this.db.$transaction(async (tx: any) => {
      const order = await tx.order.findUnique({ where: { id } }); if (!order) throw new NotFoundException('找不到訂單');
      if (!['PENDING_PAYMENT','PAYMENT_REVIEW','OVERDUE'].includes(order.status)) throw new BadRequestException('只有未付清的訂單可以延長付款期限');
      const due = new Date(Math.max(Date.now(), order.paymentDueAt?.getTime() || 0) + hours*3600000);
      const updated = await tx.order.update({ where: { id }, data: { paymentDueAt: due, expectedPaymentAt: due, status: order.status === 'PAYMENT_REVIEW' ? 'PAYMENT_REVIEW' : 'PENDING_PAYMENT' } });
      await tx.orderEvent.create({ data: { orderId: id, type: 'ADMIN_DEADLINE_EXTENDED', description: `管理員延長付款期限 ${hours} 小時：${reason}`, actorId: req.user.id } });
      return updated;
    });
  }
  @Post('cleanup-overdue') async cleanup(@Req() req: any) {
    await this.permissions.require(req.user, 'orders', 'edit');
    const result = await cleanupOverdue(this.db, req.user.id);
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'order.cleanup_overdue', targetType: 'Order', targetId: 'batch', after: result } });
    return result;
  }
  @Post('mark-overdue') async markOverdue(@Req() req: any) {
    await this.permissions.require(req.user, 'orders', 'edit');
    const now = new Date();
    const candidates = await this.db.order.findMany({ where: { status: 'PENDING_PAYMENT', paymentDueAt: { lt: now }, deletedAt: null }, select: { id: true, orderNo: true, total: true, paidAmount: true } });
    const expired = candidates.filter((order: any) => order.paidAmount < order.total);
    for (const order of expired) await this.db.$transaction([this.db.order.update({ where: { id: order.id }, data: { status: 'OVERDUE' } }), this.db.orderEvent.create({ data: { orderId: order.id, type: 'PAYMENT_OVERDUE', description: '付款期限已到，系統標記逾期' } })]);
    return { count: expired.length, orders: expired };
  }
}

@Controller('admin/orders')
@UseGuards(AuthGuard)
class AdminOrdersController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'orders', 'view'); const rows = await this.db.order.findMany({ where: { deletedAt: null }, include: { user: { select: { id: true, email: true, displayName: true } }, items: { include: { product: true } }, payments: true, events: { where: { type: 'BOOSTING_STARTED' } } }, orderBy: { createdAt: 'desc' } });
    const stocked = new Set((await this.db.accountStock.findMany({ where: { orderId: null }, select: { productId: true } })).map((r: any) => r.productId));
    return rows.map((o: any) => ({ ...o, needsAccount: o.items.some((i: any) => (i.product?.kind || 'COIN') === 'COIN' || (i.product?.kind !== 'BOT' && stocked.has(i.productId))), boosting: o.items.some((i: any) => i.product?.kind === 'BOOSTING'), started: o.events.length > 0 })); }
  @Post(':id/start-boosting') async startBoosting(@Req() req: any, @Param('id') id: string) {
    await this.permissions.require(req.user, 'orders', 'edit');
    return this.db.$transaction(async (tx: any) => {
      await tx.order.updateMany({ where: { id }, data: { updatedAt: new Date() } });
      const order = await tx.order.findUnique({ where: { id } });
      if (!order || order.paidAmount < order.total || !['PAID','PURCHASING','SUPPLIER_PROCESSING','VERIFYING','WAITING_DELIVERY'].includes(order.status)) throw new BadRequestException('此訂單目前不能開始代肝');
      if (await tx.refund.count({ where: { orderId: id, status: 'REVIEWING' } })) throw new BadRequestException('客人正在申請退款，請先處理');
      if (await tx.orderEvent.count({ where: { orderId: id, type: 'BOOSTING_STARTED' } })) throw new BadRequestException('已經開始了');
      await assertGameInfo(tx, id);
      await tx.orderEvent.create({ data: { orderId: id, type: 'BOOSTING_STARTED', description: '開始代肝，之後不可退款', actorId: req.user.id } });
      return { ok: true };
    });
  }
  @Get(':id/breakdown') async breakdown(@Req() req: any, @Param('id') id: string) {
    try { await this.permissions.require(req.user, 'orders', 'view'); } catch { await this.permissions.require(req.user, 'payments', 'view'); }
    const order = await this.db.order.findUnique({ where: { id }, include: { items: true, payments: { orderBy: { createdAt: 'desc' } } } });
    if (!order) throw new NotFoundException('找不到訂單');
    const used = await this.db.balanceEntry.findMany({ where: { orderId: id, type: 'ORDER_PAYMENT' } });
    const balanceUsed = used.reduce((n: number, e: any) => n - e.amount, 0);
    const redemption = await this.db.couponRedemption.findFirst({ where: { orderId: id }, include: { coupon: true } });
    const couponAmount = redemption?.discountAmount || 0;
    return {
      items: order.items, subtotal: order.subtotal, balanceUsed, pointsDiscount: order.pointsDiscount,
      coupon: redemption ? { code: redemption.coupon.code, amount: couponAmount } : null,
      roundOff: Math.max(0, order.subtotal - order.total - couponAmount - order.pointsDiscount),
      payable: Math.max(0, order.total - balanceUsed),
      images: order.payments.map((p: any) => p.proofUrl).filter((u: any) => typeof u === 'string' && u.startsWith('data:image/jpeg;base64,')),
    };
  }
  @Get('game-info-ids') async gameInfoIds(@Req() req: any) { await this.permissions.require(req.user, 'orders', 'view'); return (await this.db.orderGameInfo.findMany({ select: { orderId: true } })).map((r: any) => r.orderId); }
  @Get(':id/game-info') async gameInfo(@Req() req: any, @Param('id') id: string) {
    await this.permissions.require(req.user, 'orders', 'edit');
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'order.game_info.view', targetType: 'Order', targetId: id } });
    return readGameInfo(this.db, id);
  }
  @Get('holds') async holds(@Req() req: any) { await this.permissions.require(req.user, 'orders', 'view'); return this.db.orderHold.findMany({ where: { expiresAt: { gt: new Date() } } }); }
  @Post(':id/manual-paid') async manualPaid(@Req() req: any, @Param('id') id: string) {
    await this.permissions.require(req.user, 'payments', 'review');
    const result: any = await this.db.$transaction(async (tx: any) => {
      await tx.order.update({ where: { id }, data: { updatedAt: new Date() } });
      const order = await tx.order.findUnique({ where: { id } });
      const amount = order.total - order.paidAmount;
      if (!order.manual || amount <= 0 || !['PENDING_PAYMENT','OVERDUE'].includes(order.status)) throw new BadRequestException('此訂單不能人工收款');
      await tx.orderEvent.create({ data: { orderId: id, type: 'MANUAL_PAID', description: '客服確認收款', actorId: req.user.id } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'order.manual_paid', targetType: 'Order', targetId: id, after: { amount } } });
      return tx.order.update({ where: { id }, data: { paidAmount: order.total, status: 'PAID' } });
    });
    await this.db.$transaction((tx: any) => openBotTicket(tx, id, req.user.id)).catch((e: any) => console.error('bot ticket failed', e.message));
    return result;
  }
  @Patch(':id/title') async rename(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'orders', 'edit');
    const title = String(body.title || '').trim().slice(0, 80) || null;
    const order = await this.db.order.update({ where: { id }, data: { title } });
    if (order.manual) await this.db.ticket.updateMany({ where: { orderId: id }, data: { title } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'order.rename', targetType: 'Order', targetId: id, after: { title } } });
    return order;
  }
  @Get(':id/delivery-options') async deliveryOptions(@Req() req: any, @Param('id') id: string) {
    await this.permissions.require(req.user, 'orders', 'edit');
    const items = await this.db.orderItem.findMany({ where: { orderId: id }, include: { product: true } });
    const suppliers = await this.db.supplier.findMany({ where: { status: 'ACTIVE', webhookUrl: { not: null } }, select: { id: true, name: true } });
    const stock = await Promise.all(items.map((i: any) => this.db.accountStock.count({ where: { productId: i.productId, orderId: null } })));
    return { items: items.map((i: any, n: number) => ({ stock: i.product?.kind === 'BOT' ? 0 : stock[n], name: i.productName, quantity: i.quantity, total: i.quantity * (i.product?.unitSize || 1), kind: i.product?.kind || 'COIN' })), suppliers };
  }
  @Post(':id/deliver') async deliver(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    const result = await this.performDelivery(req, id, body);
    // 發貨即完成：客人不需要確認收貨
    await this.db.$transaction(async (tx: any) => {
      const claimed = await tx.order.updateMany({ where: { id, status: 'DELIVERED' }, data: { status: 'COMPLETED' } });
      if (claimed.count !== 1) return;
      const order = await tx.order.findUnique({ where: { id } });
      await applyOrderRewards(tx, order, order.userId);
      const sent = await tx.deliveryRecord.count({ where: { orderId: id } });
      await notifyOrder(tx, id, '訂單已完成', sent ? '帳號已發出，請到訂單按「查看發貨內容」' : '');
    });
    return result;
  }
  private async performDelivery(req: any, id: string, body: any) {
    await this.permissions.require(req.user, 'orders', 'edit');
    const order = await this.db.order.findUnique({ where: { id }, include: { items: { include: { product: true } } } });
    if (!order || order.paidAmount < order.total || !['PAID','PURCHASING','SUPPLIER_PROCESSING','VERIFYING','WAITING_DELIVERY'].includes(order.status)) throw new BadRequestException('此訂單目前不能發貨');
    await assertGameInfo(this.db, id);
    const deliveryNo = `DL${Date.now()}${Math.floor(Math.random()*900+100)}`;
    if (body.supplierId) {
      const supplier = await this.db.supplier.findUnique({ where: { id: String(body.supplierId) } });
      if (!supplier?.webhookUrl) throw new BadRequestException('廠商沒有設定連結');
      const list = order.items.map((i: any) => `${i.product?.name || i.productName}：${i.quantity} 份（共 ${i.quantity * (i.product?.unitSize || 1)}）`).join('\n');
      await notifySupplier(supplier.webhookUrl, `叫貨單 ${order.orderNo}\n${list}`);
      await this.db.order.update({ where: { id }, data: { status: 'SUPPLIER_PROCESSING' } });
      await this.db.orderEvent.create({ data: { orderId: id, type: 'SUPPLIER_NOTIFIED', description: '已通知廠商備貨', actorId: req.user.id } });
      return { message: '已發送給廠商' };
    }
    if (body.fromStock) {
      await this.db.$transaction(async (tx: any) => {
        const claimed = await tx.order.updateMany({ where: { id, status: order.status }, data: { status: 'DELIVERED' } });
        if (claimed.count !== 1) throw new ConflictException('訂單狀態已變更，請重新整理');
        let n = 0;
        for (const item of order.items as any[]) {
          if (item.product?.kind === 'BOT') continue;
          const rows = await tx.accountStock.findMany({ where: { productId: item.productId, orderId: null }, orderBy: { createdAt: 'asc' }, take: item.quantity });
          if ((item.product?.kind || 'COIN') !== 'COIN' && !rows.length) continue;
          if (rows.length < item.quantity) throw new BadRequestException(`「${item.productName}」庫存帳號不足`);
          for (const row of rows) {
            const taken = await tx.accountStock.updateMany({ where: { id: row.id, orderId: null }, data: { orderId: id, usedAt: new Date() } });
            if (taken.count !== 1) throw new ConflictException('帳號剛被其他訂單使用，請再試一次');
            await tx.deliveryRecord.create({ data: { deliveryNo: `${deliveryNo}-${++n}`, orderId: id, status: 'DELIVERED', payload: { sealed: row.sealed }, channel: 'WEBSITE', createdBy: req.user.id, deliveredAt: new Date() } });
          }
        }
        if (!n) throw new BadRequestException('這張訂單沒有可用的庫存帳號');
        await tx.orderEvent.create({ data: { orderId: id, type: 'DELIVERY_CREATED', description: `從庫存發出 ${n} 組帳號`, actorId: req.user.id } });
      });
      return { message: '已從庫存發貨' };
    }
    const account = String(body.account || '').trim(), password = String(body.password || ''), loginMethod = String(body.loginMethod || '').trim();
    if (!account || !loginMethod || account.length + password.length + loginMethod.length > 1000) throw new BadRequestException('請貼上帳號內容並選擇登入方式');
    const sealed = seal({ account, password, loginMethod });
    await this.db.$transaction(async (tx: any) => {
      const claimed = await tx.order.updateMany({ where: { id, status: order.status }, data: { status: 'DELIVERED' } });
      if (claimed.count !== 1) throw new ConflictException('訂單狀態已變更，請重新整理');
      await tx.deliveryRecord.create({ data: { deliveryNo, orderId: id, status: 'DELIVERED', payload: { sealed }, createdBy: req.user.id, deliveredAt: new Date() } });
      await clearHolds(tx, id);
      await tx.orderEvent.create({ data: { orderId: id, type: 'DELIVERED', description: '帳號已發貨', actorId: req.user.id } });
    });
    return { message: '已發貨' };
  }
  @Patch(':id/status') async setStatus(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'orders', 'edit');
    const allowed = ['PENDING_PAYMENT','PAYMENT_REVIEW','PAID','PURCHASING','SUPPLIER_PROCESSING','VERIFYING','WAITING_DELIVERY','DELIVERED','COMPLETED','OVERDUE','CANCELLED','REFUNDING'];
    if (!allowed.includes(body.status)) throw new BadRequestException('訂單狀態不正確');
    if (body.status === 'DELIVERED') body.status = 'COMPLETED';
    const current = await this.db.order.findUnique({ where: { id } }); if (!current || current.deletedAt) throw new NotFoundException('找不到訂單');
    if (current.status === 'CANCELLED') throw new BadRequestException('已取消的訂單不能再改狀態');
    if (!['CANCELLED','REFUNDING'].includes(body.status) && await this.db.orderEvent.count({ where: { orderId: id, type: 'STOCK_RESTORED' } })) throw new BadRequestException('此訂單已全額退款並歸還庫存，請客人重新下單');
    if (['DELIVERED','COMPLETED'].includes(body.status)) await assertGameInfo(this.db, id);
    if (['PAID','PURCHASING','SUPPLIER_PROCESSING','VERIFYING','WAITING_DELIVERY','DELIVERED','COMPLETED'].includes(body.status) && current.paidAmount < current.total) throw new BadRequestException('訂單尚未付清，不能改成此狀態（收款請走付款審核或人工收款）');
    return this.db.$transaction(async (tx: any) => {
      if (body.status === 'CANCELLED') {
        const cancelled = await cancelOrder(tx, id, req.user.id, String(body.reason || '管理員取消訂單'));
        await tx.auditLog.create({ data: { actorId: req.user.id, action: 'order.status.update', targetType: 'Order', targetId: id, before: { status: current.status }, after: { status: 'CANCELLED' }, reason: body.reason || null } });
        return cancelled;
      }
      const changed = await tx.order.updateMany({ where: { id, status: current.status }, data: { status: body.status } });
      if (changed.count !== 1) throw new ConflictException('訂單狀態已被其他人修改，請重新整理');
      const updated = await tx.order.findUnique({ where: { id } });
      if (body.status === 'DELIVERED' || body.status === 'COMPLETED') await clearHolds(tx, id);
      if (body.status === 'COMPLETED' && current.status !== 'COMPLETED') await notifyOrder(tx, id, '訂單已完成');
      if (body.status === 'REFUNDING' && current.status !== 'REFUNDING') await notifyOrder(tx, id, '訂單進入退款處理');
      if (body.status === 'COMPLETED') { await applyOrderRewards(tx, updated, updated.userId); }
      await tx.orderEvent.create({ data: { orderId: id, type: 'STATUS_CHANGED', description: `訂單狀態由 ${current.status} 調整為 ${body.status}`, actorId: req.user.id, metadata: { reason: body.reason || null } } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'order.status.update', targetType: 'Order', targetId: id, before: { status: current.status }, after: { status: body.status }, reason: body.reason || null } });
      return updated;
    });
  }
}

@Controller('admin/payments')
@UseGuards(AuthGuard)
class AdminPaymentsController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'payments', 'view'); return this.db.payment.findMany({ include: { order: { include: { user: { select: { email: true, displayName: true } } } } }, orderBy: { createdAt: 'desc' } }); }
  @Patch(':id/review') async review(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'payments', 'review');
    await assertFeature(this.db, 'payment.manual_review', 'payment');
    if (!['CONFIRMED','REJECTED'].includes(body.status)) throw new BadRequestException('審核結果不正確');
    const result: any = await this.db.$transaction(async (tx: any) => {
      const payment = await tx.payment.findUnique({ where: { id } }); if (!payment) throw new NotFoundException('找不到付款紀錄');
      if (!['REVIEWING','PENDING'].includes(payment.status)) throw new BadRequestException('此付款已審核，不能重複處理');
      await tx.order.update({ where: { id: payment.orderId }, data: { updatedAt: new Date() } });
      const order = await tx.order.findUnique({ where: { id: payment.orderId } }); if (!order) throw new NotFoundException('找不到關聯訂單');
      if (body.status === 'CONFIRMED' && order.status === 'CANCELLED') throw new BadRequestException('訂單已取消，請退回此付款並人工處理款項');
      const nextPaid = body.status === 'CONFIRMED' ? order.paidAmount + payment.amount : order.paidAmount;
      if (nextPaid > order.total) throw new BadRequestException('已付款總額不可超過訂單金額');
      const claimed = await tx.payment.updateMany({ where: { id, status: { in: ['REVIEWING','PENDING'] } }, data: { status: body.status, reviewedBy: req.user.id, reviewNote: body.note ? String(body.note).slice(0, 500) : null, paidAt: body.status === 'CONFIRMED' ? new Date() : null } });
      if (claimed.count !== 1) throw new ConflictException('付款已被其他管理員審核');
      const updatedPayment = await tx.payment.findUnique({ where: { id } });
      const nextStatus = nextPaid >= order.total ? 'PAID' : 'PENDING_PAYMENT';
      const paidOrder = await tx.order.update({ where: { id: order.id }, data: { paidAmount: nextPaid, status: order.status === 'CANCELLED' ? 'CANCELLED' : nextStatus } });
      // 無卡存款被退回：當初的抹零折扣要收回，否則沒付錢也能保有折扣
      if (body.status === 'REJECTED' && payment.method === 'CASH_DEPOSIT') {
        const submitted = await tx.orderEvent.findFirst({ where: { orderId: order.id, type: 'CASH_DEPOSIT_SUBMITTED' }, orderBy: { createdAt: 'desc' } });
        const discount = Number((submitted?.metadata as any)?.discount) || 0;
        if (discount > 0) await tx.order.update({ where: { id: order.id }, data: { total: { increment: discount }, discountAmount: { decrement: discount } } });
      }
      if (body.status === 'CONFIRMED') await holdPayment(tx, order, payment.amount);
      else if (!order.paymentDueAt || order.paymentDueAt < new Date()) await tx.order.update({ where: { id: order.id }, data: { paymentDueAt: new Date(Date.now() + await paymentTimeoutHours(tx) * 3600000) } });
      await tx.orderEvent.create({ data: { orderId: order.id, type: `PAYMENT_${body.status}`, description: `付款${body.status === 'CONFIRMED' ? '核實通過' : '退回'}：${payment.amount} 元`, actorId: req.user.id, metadata: { paymentId: id, note: body.note || null } } });
      if (body.status === 'REJECTED') await notifyOrder(tx, payment.orderId, '付款被退回', String(body.note || '請重新送出').slice(0, 200));
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'payment.review', targetType: 'Payment', targetId: id, before: { status: payment.status }, after: { status: body.status }, reason: body.note || null } });
      return { payment: updatedPayment, orderStatus: nextStatus, paidAmount: nextPaid };
    });
    await this.db.$transaction(async (tx: any) => { const p = await tx.payment.findUnique({ where: { id } }); if (p?.status === 'CONFIRMED') await openBotTicket(tx, p.orderId, req.user.id); }).catch((e: any) => console.error('bot ticket failed', e.message));
    return result;
  }
}

@Controller('admin/balances')
@UseGuards(AuthGuard)
class AdminBalancesController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Post(':userId/adjust') async adjust(@Req() req: any, @Param('userId') userId: string, @Body() body: any) {
    await this.permissions.require(req.user, 'finance', 'balance_adjust');
    const amount = Number(body.amount), reason = String(body.reason || '').trim();
    if (!Number.isSafeInteger(amount) || amount === 0 || Math.abs(amount) > 100000000 || !reason) throw new BadRequestException('調整金額或原因不正確');
    return this.db.$transaction(async (tx: any) => {
      if (!await tx.user.findUnique({ where: { id: userId } })) throw new NotFoundException('找不到會員');
      await tx.user.update({ where: { id: userId }, data: { updatedAt: new Date() } });
      const entries = await tx.balanceEntry.findMany({ where: { userId } });
      const before = entries.reduce((sum: number, e: any) => sum + e.amount, 0), after = before + amount;
      if (after < 0) throw new BadRequestException('餘額不足，不能扣成負數');
      const entry = await tx.balanceEntry.create({ data: { userId, type: amount > 0 ? 'ADMIN_CREDIT' : 'ADMIN_DEBIT', amount, balanceBefore: before, balanceAfter: after, source: `管理員調整：${reason}` } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'balance.adjust', targetType: 'User', targetId: userId, before: { balance: before }, after: { balance: after }, reason } });
      return { entry, balance: after };
    });
  }
}


@Controller('admin/suppliers')
@UseGuards(AuthGuard)
class AdminSuppliersController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'suppliers', 'view'); return this.db.supplier.findMany({ include: { quotes: { include: { product: { select: { id: true, name: true, code: true } } } } }, orderBy: { createdAt: 'desc' } }); }
  @Post() async create(@Req() req: any, @Body() body: any) {
    await this.permissions.require(req.user, 'suppliers', 'create');
    const code = String(body.code || '').trim(), name = String(body.name || '').trim();
    if (!code || !name) throw new BadRequestException('供應商編號及名稱必填');
    const supplier = await this.db.supplier.create({ data: { code, name, contactName: body.contactName ? String(body.contactName).slice(0,100) : null, contactInfo: body.contactInfo ? String(body.contactInfo).slice(0,300) : null, notes: body.notes ? String(body.notes).slice(0,1000) : null } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'supplier.create', targetType: 'Supplier', targetId: supplier.id, after: supplier as any } });
    return supplier;
  }
  @Patch(':id/webhook') async webhook(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'suppliers', 'edit');
    const url = String(body.webhookUrl || '').trim();
    if (url) {
      let host = '';
      try { const u = new URL(url); if (u.protocol === 'https:') host = u.hostname; } catch { /* 格式錯誤 */ }
      if (!host || !host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[') || /(^|\.)(localhost|local|internal)\.?$/.test(host)) throw new BadRequestException('連結必須是公開網域的 https 網址');
    }
    await this.db.supplier.update({ where: { id }, data: { webhookUrl: url || null } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'supplier.webhook', targetType: 'Supplier', targetId: id } });
    return { ok: true };
  }
  @Post(':id/quotes') async quote(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'suppliers', 'edit');
    const unitCost = Number(body.unitCost), leadTimeHours = body.leadTimeHours == null ? null : Number(body.leadTimeHours);
    if (!Number.isSafeInteger(unitCost) || unitCost < 0 || !body.productId) throw new BadRequestException('商品或報價不正確');
    return this.db.supplierQuote.upsert({ where: { id: String(body.quoteId || '__new_quote__') }, create: { supplierId: id, productId: String(body.productId), unitCost, currency: 'TWD', leadTimeHours, isPreferred: Boolean(body.isPreferred) }, update: { unitCost, leadTimeHours, isPreferred: Boolean(body.isPreferred) } });
  }
}

@Controller('admin/purchase-orders')
@UseGuards(AuthGuard)
class AdminPurchaseOrdersController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'purchasing', 'view'); return this.db.purchaseOrder.findMany({ include: { supplier: true, items: true }, orderBy: { createdAt: 'desc' } }); }
  @Post() async create(@Req() req: any, @Body() body: any) {
    await this.permissions.require(req.user, 'purchasing', 'create');
    if (body.mode === 'AUTO') await assertFeature(this.db, 'purchasing.auto', 'purchasing');
    const orderId = String(body.orderId || ''), mode = String(body.mode || 'MANUAL');
    if (!['AUTO','ASSISTED','MANUAL'].includes(mode)) throw new BadRequestException('採購模式不正確');
    const order = await this.db.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order || order.status !== 'PAID') throw new BadRequestException('只有已付款訂單可以建立採購單');
    const productIds = order.items.map((x: any) => x.productId).filter(Boolean);
    const existing = await this.db.purchaseOrder.findFirst({ where: { orderId, status: { notIn: ['CANCELLED','FAILED'] } } });
    if (existing) throw new BadRequestException(`此訂單已有採購單 ${existing.purchaseNo}`);
    const quotes = await this.db.supplierQuote.findMany({ where: { productId: { in: productIds }, supplier: { status: 'ACTIVE' } }, include: { supplier: true } });
    const selectedSupplier = String(body.supplierId || '');
    const candidates = Array.from(new Set(quotes.map((q: any) => q.supplierId))).filter((supplierId: string) => !selectedSupplier || supplierId === selectedSupplier);
    const plans = candidates.map((supplierId: string) => {
      const lines = order.items.map((line: any) => {
        const options = quotes.filter((q: any) => q.supplierId === supplierId && q.productId === line.productId).sort((a: any,b: any) => a.unitCost-b.unitCost);
        if (!options.length) return null;
        return { productId: line.productId, productName: line.productName, quantity: line.quantity, unitCost: options[0].unitCost, totalCost: options[0].unitCost * line.quantity };
      });
      return { supplierId, lines, totalCost: lines.every(Boolean) ? lines.reduce((n: number,x: any) => n+x.totalCost,0) : Number.MAX_SAFE_INTEGER };
    }).filter((x: any) => x.totalCost !== Number.MAX_SAFE_INTEGER).sort((a: any,b: any) => a.totalCost-b.totalCost);
    if (!plans.length) throw new BadRequestException(selectedSupplier ? '指定供應商缺少此訂單部分商品的報價' : '沒有單一供應商能提供此訂單的全部商品報價');
    const supplierId = plans[0].supplierId;
    const lines = plans[0].lines;
    const totalCost = lines.reduce((n: number,x: any) => n+x.totalCost,0);
    const purchaseNo = `PO${Date.now()}${Math.floor(Math.random()*900+100)}`;
    const po = await this.db.purchaseOrder.create({ data: { purchaseNo, supplierId, orderId, status: mode === 'MANUAL' ? 'PENDING' : 'READY_FOR_REVIEW', automationMode: mode, totalCost, notes: mode === 'AUTO' ? '自動採購模式仍需供應商 API 連線設定；目前建立待執行佇列，不會對外下單。' : null, items: { create: lines.filter((x: any) => !!x) as any[] } }, include: { supplier: true, items: true } });
    await this.db.orderEvent.create({ data: { orderId, type: 'PURCHASE_ORDER_CREATED', description: `建立採購單 ${purchaseNo}，模式 ${mode}`, actorId: req.user.id } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'purchase_order.create', targetType: 'PurchaseOrder', targetId: po.id, after: po as any } });
    return po;
  }
  @Patch(':id/status') async status(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'purchasing', 'edit');
    const allowed = ['PENDING','READY_FOR_REVIEW','SUBMITTED','CONFIRMED','PROCESSING','COMPLETED','CANCELLED','FAILED'];
    if (!allowed.includes(body.status)) throw new BadRequestException('採購狀態不正確');
    const po = await this.db.purchaseOrder.findUnique({ where: { id } }); if (!po) throw new NotFoundException('找不到採購單');
    const updated = await this.db.purchaseOrder.update({ where: { id }, data: { status: body.status, notes: body.note ? String(body.note).slice(0,1000) : po.notes } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'purchase_order.status', targetType: 'PurchaseOrder', targetId: id, before: { status: po.status }, after: { status: body.status }, reason: body.note || null } });
    if (po.orderId) await this.db.orderEvent.create({ data: { orderId: po.orderId, type: 'PURCHASE_STATUS_CHANGED', description: `採購單 ${po.purchaseNo} 狀態更新為 ${body.status}`, actorId: req.user.id } });
    return updated;
  }
}

/** 傳到店家自己的 Discord 頻道；失敗不影響客人操作 */
function notifyStaff(content: string) {
  const url = process.env.DISCORD_STAFF_WEBHOOK_URL;
  if (url) notifySupplier(url, content).catch(() => console.warn('Discord 通知發送失敗'));
}

@Controller('admin/account-stock')
@UseGuards(AuthGuard)
class AccountStockController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) {
    await this.permissions.require(req.user, 'deliveries', 'view');
    const products = await this.db.product.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
    const rows = await this.db.accountStock.findMany({ where: { orderId: null }, orderBy: { createdAt: 'asc' } });
    return { products, accounts: rows.map((r: any) => ({ id: r.id, productId: r.productId, account: unseal(r.sealed).account })) };
  }
  @Post() async add(@Req() req: any, @Body() body: any) {
    await this.permissions.require(req.user, 'deliveries', 'create');
    const productId = String(body.productId || ''), account = String(body.account || '').trim(), password = String(body.password || ''), loginMethod = String(body.loginMethod || '').trim();
    if (!account || !loginMethod || account.length + password.length + loginMethod.length > 1000) throw new BadRequestException('請貼上帳號內容並選擇登入方式');
    if (!await this.db.product.findUnique({ where: { id: productId } })) throw new BadRequestException('請選擇商品');
    const row = await this.db.accountStock.create({ data: { productId, sealed: seal({ account, password, loginMethod }) } });
    return { id: row.id };
  }
  @Post(':id/remove') async remove(@Req() req: any, @Param('id') id: string) {
    await this.permissions.require(req.user, 'deliveries', 'create');
    await this.db.accountStock.deleteMany({ where: { id, orderId: null } });
    return { ok: true };
  }
}

@Controller('admin/deliveries')
@UseGuards(AuthGuard)
class AdminDeliveriesController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'deliveries', 'view'); return this.db.deliveryRecord.findMany({ include: { order: { include: { user: { select: { email: true, displayName: true } } } } }, orderBy: { createdAt: 'desc' } }); }
  @Post() async create(@Req() req: any, @Body() body: any) {
    await this.permissions.require(req.user, 'deliveries', 'create');
    const orderId = String(body.orderId || ''), channel = String(body.channel || 'WEBSITE');
    const order = await this.db.order.findUnique({ where: { id: orderId } });
    if (!order || order.paidAmount < order.total || !['PAID','PURCHASING','SUPPLIER_PROCESSING','VERIFYING','WAITING_DELIVERY'].includes(order.status)) throw new BadRequestException('訂單尚未達到可發貨狀態');
    if (!body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload)) throw new BadRequestException('發貨內容格式不正確');
    const deliveryNo = `DL${Date.now()}${Math.floor(Math.random()*900+100)}`;
    return this.db.$transaction(async (tx: any) => {
      const claimed = await tx.order.updateMany({ where: { id: orderId, status: { in: ['PAID','PURCHASING','SUPPLIER_PROCESSING','VERIFYING','WAITING_DELIVERY'] } }, data: { status: 'DELIVERED' } });
      if (claimed.count !== 1) throw new ConflictException('訂單狀態已變更或已發貨，請重新整理');
      const record = await tx.deliveryRecord.create({ data: { deliveryNo, orderId, channel, payload: body.payload, createdBy: req.user.id, status: 'DELIVERED', deliveredAt: new Date() } });
      await tx.orderEvent.create({ data: { orderId, type: 'DELIVERY_CREATED', description: `建立發貨紀錄 ${deliveryNo}，管道 ${channel}`, actorId: req.user.id } });
      await tx.auditLog.create({ data: { actorId: req.user.id, action: 'delivery.create', targetType: 'DeliveryRecord', targetId: record.id, after: { deliveryNo, channel, status: record.status } } });
      return record;
    });
  }
}

@Controller('deliveries')
@UseGuards(AuthGuard)
class MemberDeliveriesController {
  constructor(private db: PrismaService) {}
  @Get() async list(@Req() req: any) { return this.db.deliveryRecord.findMany({ where: { order: { userId: req.user.id } }, select: { id: true, deliveryNo: true, orderId: true, status: true, channel: true, payload: true, deliveredAt: true, createdAt: true }, orderBy: { createdAt: 'desc' } }); }
}

@Controller('tickets')
@UseGuards(AuthGuard)
class TicketsController {
  constructor(private db: PrismaService) {}
  @Get() async list(@Req() req: any) { return this.db.ticket.findMany({ where: { userId: req.user.id, deletedAt: null, status: { not: 'CLOSED' } }, include: { messages: { where: { isInternal: false }, orderBy: { createdAt: 'asc' } } }, orderBy: { createdAt: 'desc' } }); }
  @Post() async create(@Req() req: any, @Body() body: any) {
    const subject = String(body.subject || '').trim(); if (!subject || subject.length > 120) throw new BadRequestException('工單標題須為 1 至 120 字');
    const ticketNo = `TK${Date.now()}${Math.floor(Math.random()*900+100)}`;
    const orderId = body.orderId ? String(body.orderId) : null;
    if (orderId && !await this.db.order.findFirst({ where: { id: orderId, userId: req.user.id, deletedAt: null } })) throw new NotFoundException('找不到訂單');
    notifyStaff(`新的客服工單｜${req.user.email}｜${subject}`);
    return this.db.$transaction(async (tx: any) => {
      return tx.ticket.create({ data: { ticketNo, userId: req.user.id, orderId, messages: { create: { senderId: req.user.id, body: subject + (body.message ? `\n${String(body.message).slice(0,3000)}` : '') } } }, include: { messages: true } });
    });
  }
  @Post(':id/messages') async message(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    const text = String(body.body || '').trim(); if (!text || text.length > 3000) throw new BadRequestException('訊息須為 1 至 3000 字');
    const ticket = await this.db.ticket.findFirst({ where: { id, userId: req.user.id, deletedAt: null, status: { not: 'CLOSED' } } }); if (!ticket) throw new NotFoundException('找不到工單');
    const msg = await this.db.ticketMessage.create({ data: { ticketId: id, senderId: req.user.id, body: text } });
    if (ticket.discordThreadId) await this.db.discordOutbox.create({ data: { eventType: 'TICKET_MESSAGE', threadId: ticket.discordThreadId, payload: { ticketNo: ticket.ticketNo, sender: req.user.email, body: text } } });
    return msg;
  }
}

@Controller('admin/tickets')
@UseGuards(AuthGuard)
class AdminTicketsController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'tickets', 'view'); const tickets = await this.db.ticket.findMany({ include: { user: { select: { email: true, displayName: true, discordId: true } }, messages: { orderBy: { createdAt: 'asc' } } }, orderBy: { createdAt: 'desc' } }); return Promise.all(tickets.map(async (t: any) => ({ ...t, user: t.user && await withAvatar(t.user) }))); }
  @Post(':id/messages') async reply(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'tickets', 'reply');
    const text = String(body.body || '').trim(); if (!text || text.length > 3000) throw new BadRequestException('回覆須為 1 至 3000 字');
    const ticket = await this.db.ticket.findUnique({ where: { id } }); if (!ticket) throw new NotFoundException('找不到工單');
    const msg = await this.db.ticketMessage.create({ data: { ticketId: id, senderId: req.user.id, body: text } });
    if (ticket.discordThreadId) await this.db.discordOutbox.create({ data: { eventType: 'TICKET_REPLY', threadId: ticket.discordThreadId, payload: { ticketNo: ticket.ticketNo, sender: req.user.email, body: text } } });
    return msg;
  }
  @Patch(':id') async update(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'tickets', 'edit');
    const data: any = {}; for (const key of ['status','priority','assignedTo','discordThreadId']) if (body[key] !== undefined) data[key] = body[key];
    if (data.status !== undefined && !['OPEN','RESOLVED','CLOSED'].includes(data.status)) throw new BadRequestException('工單狀態不正確');
    if (typeof body.deleted === 'boolean') data.deletedAt = body.deleted ? new Date() : null;
    return this.db.$transaction(async (tx: any) => {
      if (body.cancelOrder === true) {
        const ticket = await tx.ticket.findUnique({ where: { id } });
        if (!ticket?.orderId) throw new BadRequestException('此工單沒有關聯訂單');
        data.status = 'CLOSED';
        await cancelOrder(tx, ticket.orderId, req.user.id, `關閉工單 ${ticket.ticketNo} 並取消訂單`);
        await tx.auditLog.create({ data: { actorId: req.user.id, action: 'ticket.close.cancel_order', targetType: 'Ticket', targetId: id, after: { orderId: ticket.orderId } } });
      }
      if (body.title !== undefined) data.title = String(body.title).trim().slice(0, 80) || null;
      const saved = await tx.ticket.update({ where: { id }, data });
      // 只改名稱，不改狀態；純人工訂單名稱同步
      if (body.title !== undefined && saved.orderId) await tx.order.updateMany({ where: { id: saved.orderId, manual: true }, data: { title: data.title } });
      return saved;
    });
  }
}

@Controller('integrations/discord')
class DiscordInboundController {
  constructor(private db: PrismaService) {}
  @Post('inbound') async inbound(@Req() req: any, @Body() body: any) {
    const secret = process.env.DISCORD_INBOUND_SECRET || '';
    const digest = (v: unknown) => createHash('sha256').update(String(v ?? '')).digest();
    if (!secret || !timingSafeEqual(digest(req.headers['x-integration-secret']), digest(secret))) throw new UnauthorizedException('整合驗證失敗');
    const threadId = String(body.threadId || ''), text = String(body.body || '').trim();
    if (!threadId || !text || text.length > 3000) throw new BadRequestException('Discord 訊息格式不正確');
    const ticket = await this.db.ticket.findFirst({ where: { discordThreadId: threadId } }); if (!ticket) throw new NotFoundException('找不到對應工單');
    return this.db.ticketMessage.create({ data: { ticketId: ticket.id, senderId: String(body.senderId || 'discord'), body: text } });
  }
}

@Controller('admin/discord-outbox')
@UseGuards(AuthGuard)
class DiscordOutboxController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'integrations', 'view'); return this.db.discordOutbox.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }); }
  @Post('dispatch') async dispatch(@Req() req: any) {
    await this.permissions.require(req.user, 'integrations', 'manage');
    const token = process.env.DISCORD_BOT_TOKEN || '';
    if (!token) throw new BadRequestException('尚未設定 DISCORD_BOT_TOKEN；訊息保留在待發送佇列');
    await assertFeature(this.db, 'discord.notifications', 'integrations');
    const staleBefore = new Date(Date.now() - 5 * 60 * 1000);
    const pending = await this.db.discordOutbox.findMany({ where: { attempts: { lt: 8 }, OR: [{ status: { in: ['PENDING','FAILED'] } }, { status: 'PROCESSING', lockedAt: { lt: staleBefore } }], AND: [{ OR: [{ threadId: { not: null } }, { channelId: { not: null } }] }] }, orderBy: { createdAt: 'asc' }, take: 25 });
    let sent = 0, failed = 0, skipped = 0;
    for (const item of pending) {
      const claimed = await this.db.discordOutbox.updateMany({ where: { id: item.id, attempts: { lt: 8 }, OR: [{ status: { in: ['PENDING','FAILED'] } }, { status: 'PROCESSING', lockedAt: { lt: staleBefore } }] }, data: { status: 'PROCESSING', lockedAt: new Date(), attempts: { increment: 1 } } });
      if (claimed.count !== 1) { skipped++; continue; }
      try {
        const payload: any = item.payload || {};
        const targetId = item.threadId || item.channelId;
        const content = item.eventType === 'REVIEW_APPROVED' ? `**商城新評價**｜${payload.anonymous ? '匿名會員' : '會員'}\n${'★'.repeat(Number(payload.rating || 0))}\n${String(payload.content || '').slice(0,1500)}` : `**${payload.ticketNo || '客服工單'}**｜${payload.sender || '客服'}\n${String(payload.body || '').slice(0,1800)}`;
        const response = await fetch(`https://discord.com/api/v10/channels/${targetId}/messages`, { method: 'POST', headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ content, nonce: item.id, enforce_nonce: true, allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error(`Discord API ${response.status}`);
        await this.db.discordOutbox.update({ where: { id: item.id }, data: { status: 'SENT', sentAt: new Date(), lockedAt: null, lastError: null } }); sent++;
      } catch (e: any) {
        const attempts = item.attempts + 1;
        await this.db.discordOutbox.update({ where: { id: item.id }, data: { status: attempts >= 8 ? 'FAILED_PERMANENT' : 'FAILED', lockedAt: null, lastError: String(e?.message || e).slice(0,500) } }); failed++;
      }
    }
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'discord.outbox.dispatch', targetType: 'DiscordOutbox', after: { sent, failed, skipped } } });
    return { processed: pending.length, sent, failed, skipped };
  }
}



@Controller('admin/staff')
@UseGuards(AuthGuard)
class AdminStaffController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) {
    await this.permissions.require(req.user, 'staff', 'view');
    return this.db.user.findMany({ where: { role: 'STAFF' }, select: { id: true, email: true, displayName: true, isActive: true, createdAt: true, staffProfile: true }, orderBy: { createdAt: 'desc' } });
  }
  @Post() async create(@Req() req: any, @Body() body: any) {
    await this.permissions.require(req.user, 'staff', 'create');
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 10 || Buffer.byteLength(password, 'utf8') > 72) throw new BadRequestException('Email 格式錯誤，或密碼須至少 10 字且不超過 72 bytes');
    const existing = await this.db.user.findUnique({ where: { email } }); if (existing) throw new BadRequestException('Email 已存在');
    const user = await this.db.user.create({ data: { email, displayName: String(body.displayName || email).slice(0,40), passwordHash: await bcrypt.hash(password, 12), role: 'STAFF', staffProfile: { create: { baseSalary: Math.max(0, Number(body.baseSalary) || 0), commissionRate: Math.max(0, Math.min(100, Number(body.commissionRate) || 0)), salaryMode: String(body.salaryMode || 'FIXED') } } }, include: { staffProfile: true } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'staff.create', targetType: 'User', targetId: user.id, after: { email, role: 'STAFF', staffProfile: user.staffProfile } } });
    return safeUser(user);
  }
  @Patch(':id') async update(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'staff', 'edit');
    const user = await this.db.user.findFirst({ where: { id, role: 'STAFF' }, include: { staffProfile: true } }); if (!user) throw new NotFoundException('找不到員工');
    const profile = await this.db.staffProfile.upsert({ where: { userId: id }, create: { userId: id }, update: { baseSalary: body.baseSalary === undefined ? undefined : Math.max(0, Number(body.baseSalary)), commissionRate: body.commissionRate === undefined ? undefined : Math.max(0, Math.min(100, Number(body.commissionRate))), salaryMode: body.salaryMode, isActive: body.isActive, note: body.note } });
    const updated = await this.db.user.update({ where: { id }, data: { isActive: body.accountActive === undefined ? undefined : Boolean(body.accountActive) } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'staff.update', targetType: 'User', targetId: id, before: { isActive: user.isActive, profile: user.staffProfile } as any, after: { isActive: updated.isActive, profile } as any } });
    return { user: safeUser(updated), profile };
  }
}

@Controller('admin/payroll')
@UseGuards(AuthGuard)
class AdminPayrollController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'payroll', 'view'); return this.db.payrollRecord.findMany({ include: { staff: { include: { user: { select: { email: true, displayName: true } } } } }, orderBy: [{ period: 'desc' }, { createdAt: 'desc' }] }); }
  @Post('generate') async generate(@Req() req: any, @Body() body: any) {
    await this.permissions.require(req.user, 'payroll', 'generate');
    const period = String(body.period || ''); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new BadRequestException('薪資月份格式須為 YYYY-MM');
    const start = new Date(`${period}-01T00:00:00+08:00`); const [y, m] = period.split('-').map(Number); const end = new Date(`${m === 12 ? y + 1 : y}-${String(m % 12 + 1).padStart(2, '0')}-01T00:00:00+08:00`);
    const staff = await this.db.staffProfile.findMany({ where: { isActive: true }, include: { user: true } });
    const results = [];
    for (const profile of staff) {
      const existing = await this.db.payrollRecord.findUnique({ where: { staffId_period: { staffId: profile.id, period } } }); if (existing) { results.push(existing); continue; }
      const confirmedPayments = await this.db.payment.findMany({ where: { status: 'CONFIRMED', reviewedBy: profile.userId, paidAt: { gte: start, lt: end } }, select: { amount: true } });
      const commissionAmount = Math.floor(confirmedPayments.reduce((n: number, payment: any) => n + payment.amount, 0) * profile.commissionRate / 100);
      const fees = await this.db.serviceFeeRecord.aggregate({ where: { staffUserId: profile.userId, createdAt: { gte: start, lt: end } }, _sum: { amount: true } });
      const baseAmount = profile.salaryMode === 'COMMISSION_ONLY' ? 0 : profile.baseSalary;
      const serviceFeeAmount = fees._sum.amount || 0;
      results.push(await this.db.payrollRecord.create({ data: { staffId: profile.id, period, baseAmount, commissionAmount, serviceFeeAmount, totalAmount: baseAmount + commissionAmount + serviceFeeAmount } }));
    }
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'payroll.generate', targetType: 'PayrollRecord', after: { period, count: results.length } } });
    return results;
  }
  @Patch(':id') async update(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'payroll', 'approve');
    const record = await this.db.payrollRecord.findUnique({ where: { id } }); if (!record) throw new NotFoundException('找不到薪資紀錄');
    if (record.status === 'PAID') throw new BadRequestException('已付款薪資不可修改');
    const adjustment = body.adjustment === undefined ? record.adjustment : Number(body.adjustment);
    if (!Number.isSafeInteger(adjustment)) throw new BadRequestException('調整金額格式錯誤');
    const status = String(body.status || record.status); if (!['DRAFT','APPROVED','PAID'].includes(status)) throw new BadRequestException('薪資狀態不正確');
    const updated = await this.db.payrollRecord.update({ where: { id }, data: { adjustment, totalAmount: record.baseAmount + record.commissionAmount + record.serviceFeeAmount + adjustment, status, approvedBy: status === 'APPROVED' || status === 'PAID' ? req.user.id : undefined, paidAt: status === 'PAID' ? new Date() : undefined, note: body.note === undefined ? record.note : String(body.note).slice(0,1000) } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'payroll.update', targetType: 'PayrollRecord', targetId: id, before: record as any, after: updated as any, reason: body.note || null } }); return updated;
  }
}

@Controller('admin/service-fees')
@UseGuards(AuthGuard)
class AdminServiceFeesController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'service_fees', 'view'); return this.db.serviceFeeRecord.findMany({ orderBy: { createdAt: 'desc' }, take: 300 }); }
  @Post() async create(@Req() req: any, @Body() body: any) {
    await this.permissions.require(req.user, 'service_fees', 'create');
    const staffUserId = String(body.staffUserId || ''), amount = Number(body.amount), description = String(body.description || '').trim();
    if (!Number.isSafeInteger(amount) || amount < 0 || !description) throw new BadRequestException('客服費金額或說明不正確');
    const staff = await this.db.user.findFirst({ where: { id: staffUserId, role: 'STAFF' } }); if (!staff) throw new BadRequestException('指定人員不是有效員工');
    const record = await this.db.serviceFeeRecord.create({ data: { staffUserId, amount, description, orderId: body.orderId || null, createdBy: req.user.id } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'service_fee.create', targetType: 'ServiceFeeRecord', targetId: record.id, after: record as any } }); return record;
  }
}

@Controller('admin/analytics')
@UseGuards(AuthGuard)
class AdminAnalyticsController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async summary(@Req() req: any) {
    await this.permissions.require(req.user, 'analytics', 'view');
    const [orders, users, products, payments, topups, refunds, recentOrders] = await Promise.all([
      this.db.order.aggregate({ where: { deletedAt: null }, _count: { id: true }, _sum: { total: true, paidAmount: true } }),
      this.db.user.count({ where: { role: 'MEMBER' } }), this.db.product.count(),
      this.db.payment.aggregate({ where: { status: 'CONFIRMED' }, _sum: { amount: true }, _count: { id: true } }),
      this.db.topUpRequest.aggregate({ where: { status: 'APPROVED' }, _sum: { amount: true } }),
      this.db.refund.aggregate({ where: { status: 'APPROVED' }, _sum: { amount: true } }),
      this.db.order.findMany({ where: { deletedAt: null }, select: { orderNo: true, total: true, paidAmount: true, status: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 12 })
    ]);
    const [allProducts, lines] = await Promise.all([
      this.db.product.findMany({ select: { id: true, name: true, stock: true } }),
      this.db.orderItem.findMany({ where: { order: { deletedAt: null, status: { in: ['PAID','PURCHASING','SUPPLIER_PROCESSING','VERIFYING','WAITING_DELIVERY','DELIVERED','COMPLETED'] } } } })
    ]);
    const productStats = allProducts.map((p: any) => {
      const mine = lines.filter((l: any) => l.productId === p.id);
      return { ...p, orderCount: new Set(mine.map((l: any) => l.orderId)).size, sold: mine.reduce((n: number, l: any) => n + l.quantity, 0), amount: mine.reduce((n: number, l: any) => n + l.totalPrice, 0) };
    }).sort((a: any, b: any) => b.amount - a.amount);
    return { productStats, orderCount: orders._count.id, orderAmount: orders._sum.total || 0, paidAmount: orders._sum.paidAmount || 0, memberCount: users, productCount: products, confirmedPaymentAmount: payments._sum.amount || 0, confirmedPaymentCount: payments._count.id, approvedTopupAmount: topups._sum.amount || 0, approvedRefundAmount: refunds._sum.amount || 0, recentOrders };
  }
}

@Controller('admin/coupons')
@UseGuards(AuthGuard)
class AdminCouponsController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'marketing', 'view'); return this.db.coupon.findMany({ orderBy: { code: 'asc' } }); }
  @Post() async create(@Req() req: any, @Body() body: any) {
    await this.permissions.require(req.user, 'marketing', 'edit');
    const code = String(body.code || '').trim().toUpperCase(), type = String(body.type || 'FIXED'), value = Number(body.value);
    if (!/^[A-Z0-9_-]{3,32}$/.test(code) || !['FIXED','PERCENT'].includes(type) || !Number.isSafeInteger(value) || value < 1 || (type === 'PERCENT' && value > 100)) throw new BadRequestException('優惠券資料不正確');
    const coupon = await this.db.coupon.create({ data: { code, type, value, usageLimit: body.usageLimit == null ? null : Math.max(1, Number(body.usageLimit)), expiresAt: body.expiresAt ? new Date(body.expiresAt) : null, isActive: body.isActive !== false, perUserOnce: body.perUserOnce !== false } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'coupon.create', targetType: 'Coupon', targetId: coupon.id, after: coupon as any } }); return coupon;
  }
  @Patch(':id') async update(@Req() req: any, @Param('id') id: string, @Body() body: any) { await this.permissions.require(req.user, 'marketing', 'edit'); const before = await this.db.coupon.findUnique({ where: { id } }); if (!before) throw new NotFoundException('找不到優惠券'); const updated = await this.db.coupon.update({ where: { id }, data: { isActive: body.isActive, usageLimit: body.usageLimit } }); await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'coupon.update', targetType: 'Coupon', targetId: id, before: before as any, after: updated as any } }); return updated; }
}

@Controller('coupons')
@UseGuards(AuthGuard)
class MemberCouponsController {
  constructor(private db: PrismaService) {}
  @Post('validate') async validate(@Req() req: any, @Body() body: any) {
    await assertFeature(this.db, 'marketing.promotions', 'marketing');
    const code = String(body.code || '').trim().toUpperCase(), subtotal = Number(body.subtotal);
    if (!Number.isSafeInteger(subtotal) || subtotal < 1) throw new BadRequestException('訂單金額不正確');
    const coupon = await this.db.coupon.findUnique({ where: { code } });
    if (!coupon || !coupon.isActive || (coupon.expiresAt && coupon.expiresAt < new Date()) || (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit)) throw new BadRequestException('優惠券不存在、已停用或已過期');
    const used = await this.db.couponRedemption.count({ where: { couponId: coupon.id, userId: req.user.id } }); if (coupon.perUserOnce && used) throw new BadRequestException('此優惠券每位會員限用一次');
    const discountAmount = coupon.type === 'PERCENT' ? Math.floor(subtotal * coupon.value / 100) : Math.min(subtotal, coupon.value);
    return { code: coupon.code, discountAmount, total: Math.max(0, subtotal - discountAmount), message: '試算成功；建立訂單時仍會再次核對。' };
  }
}


@Controller('admin/members')
@UseGuards(AuthGuard)
class AdminMembersController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'members', 'view'); const members = await this.db.user.findMany({ where: { role: 'MEMBER' }, select: { discordId: true, id: true, email: true, displayName: true, tier: true, points: true, tierManuallySet: true, isActive: true, createdAt: true, _count: { select: { orders: true } } }, orderBy: { createdAt: 'desc' } }); return Promise.all(members.map(withAvatar)); }
  @Patch(':id') async update(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.permissions.require(req.user, 'members', 'edit');
    const before = await this.db.user.findFirst({ where: { id, role: 'MEMBER' } }); if (!before) throw new NotFoundException('找不到會員');
    const data: any = {};
    if (body.discordId !== undefined) {
      const discordId = String(body.discordId || '').trim();
      if (discordId && !isDiscordId(discordId)) throw new BadRequestException('Discord ID 是 17 至 20 位數字');
      if (discordId && await this.db.user.count({ where: { discordId, id: { not: id } } })) throw new BadRequestException('此 Discord ID 已綁定其他帳號');
      data.discordId = discordId || null;
    }
    if (body.tier !== undefined) { const tier = String(body.tier); if (!['NORMAL','SILVER','GOLD','DIAMOND'].includes(tier)) throw new BadRequestException('會員等級不正確'); data.tier = tier; data.tierManuallySet = true; }
    if (body.points !== undefined) throw new BadRequestException('點數請使用點數調整功能，以保留流水帳紀錄');
    if (body.isActive !== undefined) data.isActive = Boolean(body.isActive);
    if (body.tierManuallySet !== undefined) data.tierManuallySet = Boolean(body.tierManuallySet);
    const updated = await this.db.user.update({ where: { id }, data });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'member.update', targetType: 'User', targetId: id, before: { tier: before.tier, points: before.points, isActive: before.isActive }, after: { tier: updated.tier, points: updated.points, isActive: updated.isActive } } }); return safeUser(updated);
  }
}
@Controller('admin/audit')
@UseGuards(AuthGuard)
class AdminAuditController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) { await this.permissions.require(req.user, 'audit', 'view'); return this.db.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 300 }); }
}

async function applyOrderRewards(tx: any, order: any, userId: string) {
  const currentOrder = await tx.order.findUnique({ where: { id: order.id } });
  if (!currentOrder || currentOrder.pointsAwarded) return;
  const settings = await tx.loyaltySetting.findUnique({ where: { id: 'default' } });
  const earnEvery = Math.max(1, settings?.pointEarnPerAmount || 100);
  const earned = Math.floor(Math.max(0, currentOrder.total) / earnEvery);
  if (earned > 0) {
    await tx.user.update({ where: { id: userId }, data: { updatedAt: new Date() } });
    const member = await tx.user.findUnique({ where: { id: userId }, select: { points: true } });
    const before = member?.points || 0, after = before + earned;
    await tx.user.update({ where: { id: userId }, data: { points: { increment: earned } } });
    await tx.pointsLedger.create({ data: { userId, amount: earned, balanceBefore: before, balanceAfter: after, type: 'ORDER_EARN', source: `訂單 ${currentOrder.orderNo} 消費回饋`, orderId: currentOrder.id } });
    await tx.userNotification.create({ data: { userId, type: 'POINTS_EARNED', title: '消費點數已入帳', body: `訂單 ${currentOrder.orderNo} 獲得 ${earned} 點`, targetUrl: '/account' } });
  }
  await tx.order.update({ where: { id: currentOrder.id }, data: { pointsAwarded: true } });
  const referralEnabled = await tx.featureSwitch.findFirst({ where: { key: 'marketing.referrals', enabled: false } });
  const referral = referralEnabled || currentOrder.total <= 0 ? null : await tx.referral.findUnique({ where: { inviteeId: userId } });
  if (referral && referral.status === 'WAITING_FIRST_PURCHASE') {
    const inviterPoints = Math.max(0, settings?.referralInviterPoints ?? 100), inviteePoints = Math.max(0, settings?.referralInviteePoints ?? 50);
    for (const [targetId, amount, type] of [[referral.inviterId, inviterPoints, 'REFERRAL_INVITER'], [referral.inviteeId, inviteePoints, 'REFERRAL_INVITEE']] as any[]) {
      if (!amount) continue;
      await tx.user.update({ where: { id: targetId }, data: { updatedAt: new Date() } });
      const target = await tx.user.findUnique({ where: { id: targetId }, select: { points: true } });
      if (!target) continue;
      await tx.user.update({ where: { id: targetId }, data: { points: { increment: amount } } });
      await tx.pointsLedger.create({ data: { userId: targetId, amount, balanceBefore: target.points, balanceAfter: target.points + amount, type, source: `推薦獎勵：${currentOrder.orderNo}`, orderId: currentOrder.id } });
      await tx.userNotification.create({ data: { userId: targetId, type: 'REFERRAL_REWARD', title: '推薦獎勵已入帳', body: `獲得 ${amount} 點`, targetUrl: '/account' } });
    }
    await tx.referral.update({ where: { id: referral.id }, data: { status: 'REWARDED', inviterPoints, inviteePoints, rewardAt: new Date() } });
  }
  if (settings?.autoUpgrade !== false) {
    const member = await tx.user.findUnique({ where: { id: userId }, select: { tierManuallySet: true } });
    if (!member?.tierManuallySet) {
      const spend = await tx.order.aggregate({ where: { userId, status: { notIn: ['CANCELLED'] } }, _sum: { paidAmount: true } });
      const total = spend._sum.paidAmount || 0;
      const tier = total >= (settings?.diamondSpend ?? 20000) ? 'DIAMOND' : total >= (settings?.goldSpend ?? 5000) ? 'GOLD' : total >= (settings?.silverSpend ?? 1000) ? 'SILVER' : 'NORMAL';
      await tx.user.update({ where: { id: userId }, data: { tier } });
    }
  }
}

@Controller('reviews')
@UseGuards(AuthGuard)
class MemberReviewsController {
  constructor(private db: PrismaService) {}
  @Get('mine') async mine(@Req() req: any) { return this.db.review.findMany({ where: { userId: req.user.id }, include: { product: { select: { name: true, code: true } }, order: { select: { orderNo: true } } }, orderBy: { createdAt: 'desc' } }); }
  @Post() async create(@Req() req: any, @Body() body: any) {
    const orderId = String(body.orderId || ''), productId = body.productId ? String(body.productId) : null, rating = Number(body.rating), content = String(body.content || '').trim();
    if (!orderId || !Number.isInteger(rating) || rating < 1 || rating > 5 || content.length > 1000) throw new BadRequestException('評價資料不正確');
    const order = await this.db.order.findFirst({ where: { id: orderId, userId: req.user.id, status: { in: ['DELIVERED','COMPLETED'] } }, include: { items: true } });
    if (!order) throw new BadRequestException('只有已發貨或已完成的訂單可以評價');
    if (productId && !order.items.some((item: any) => item.productId === productId)) throw new BadRequestException('商品不屬於這筆訂單');
    const duplicate = await this.db.review.findFirst({ where: { orderId, productId } }); if (duplicate) throw new BadRequestException('這筆訂單的此項目已評價');
    const settings = await this.db.loyaltySetting.findUnique({ where: { id: 'default' } });
    const since = new Date(Date.now() - 60 * 60 * 1000), burst = await this.db.review.count({ where: { userId: req.user.id, createdAt: { gte: since } } });
    const status = burst >= (settings?.reviewBurstLimit ?? 3) ? 'HIGHER_APPROVAL' : rating === 5 ? 'APPROVED' : 'PENDING';
    const review = await this.db.review.create({ data: { userId: req.user.id, orderId, productId, reviewKey: `${orderId}:${productId || 'STORE'}`, rating, content: content || null, isAnonymous: Boolean(body.isAnonymous), status } });
    if (status === 'APPROVED') await this.db.discordOutbox.create({ data: { eventType: 'REVIEW_APPROVED', channelId: process.env.DISCORD_REVIEW_CHANNEL_ID || null, payload: { reviewId: review.id, rating, content: content || '', anonymous: Boolean(body.isAnonymous) } } });
    return review;
  }
}

@Controller('public-reviews')
class PublicReviewsController {
  constructor(private db: PrismaService) {}
  @Get() async list(@Query('productId') rawProductId: unknown) {
    const productId = typeof rawProductId === 'string' ? rawProductId : '';
    return this.db.review.findMany({ where: { status: 'APPROVED', ...(productId ? { productId } : {}) }, include: { product: { select: { name: true, code: true } }, order: { select: { orderNo: true } }, user: { select: { displayName: true } } }, orderBy: { createdAt: 'desc' }, take: 100 }).then((rows: any[]) => rows.map((r: any) => ({ id: r.id, rating: r.rating, content: r.content, createdAt: r.createdAt, product: r.product, displayName: r.isAnonymous ? '匿名會員' : (r.user?.displayName || '會員') })));
  }
}

@Controller('admin/reviews')
@UseGuards(AuthGuard)
class AdminReviewsController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any, @Query('status') status: string) { await this.permissions.require(req.user, 'reviews', 'view'); return this.db.review.findMany({ where: status ? { status } : {}, include: { user: { select: { email: true, displayName: true } }, product: { select: { name: true, code: true } }, order: { select: { orderNo: true } } }, orderBy: { createdAt: 'desc' } }); }
  @Patch(':id') async moderate(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    const review = await this.db.review.findUnique({ where: { id } }); if (!review) throw new NotFoundException('找不到評價');
    if (!['APPROVED','REJECTED'].includes(body.status)) throw new BadRequestException('審核狀態不正確');
    await this.permissions.require(req.user, 'reviews', review.status === 'HIGHER_APPROVAL' ? 'high_approve' : 'approve');
    const updated = await this.db.review.update({ where: { id }, data: { status: body.status, moderationNote: body.note ? String(body.note).slice(0,500) : null, reviewedBy: req.user.id, reviewedAt: new Date() } });
    if (body.status === 'APPROVED') await this.db.discordOutbox.create({ data: { eventType: 'REVIEW_APPROVED', channelId: process.env.DISCORD_REVIEW_CHANNEL_ID || null, payload: { reviewId: id, rating: review.rating, content: review.content || '', anonymous: review.isAnonymous } } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'review.moderate', targetType: 'Review', targetId: id, before: { status: review.status }, after: { status: updated.status }, reason: body.note || null } });
    return updated;
  }
}

@Controller('loyalty')
@UseGuards(AuthGuard)
class LoyaltyController {
  constructor(private db: PrismaService) {}
  @Get() async overview(@Req() req: any) {
    let user = await this.db.user.findUnique({ where: { id: req.user.id }, select: { tier: true, tierManuallySet: true, points: true, referralCode: true } });
    if (user && !user.referralCode) { const code = `DF${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random()*900+100)}`; user = await this.db.user.update({ where: { id: req.user.id }, data: { referralCode: code }, select: { tier: true, tierManuallySet: true, points: true, referralCode: true } }); }
    const [settings, referrals, ledger] = await Promise.all([this.db.loyaltySetting.findUnique({ where: { id: 'default' } }), this.db.referral.count({ where: { inviterId: req.user.id } }), this.db.pointsLedger.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, take: 50 })]);
    return { ...user, settings: settings || { pointEarnPerAmount: 100, pointRedeemValue: 1, maxRedeemPercent: 30 }, referralCount: referrals, ledger };
  }
}

@Controller('admin/loyalty')
@UseGuards(AuthGuard)
class AdminLoyaltyController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async get(@Req() req: any) { await this.permissions.require(req.user, 'marketing', 'view'); return this.db.loyaltySetting.upsert({ where: { id: 'default' }, create: {}, update: {} }); }
  @Patch() async update(@Req() req: any, @Body() body: any) {
    await this.permissions.require(req.user, 'marketing', 'edit');
    const fields = ['silverSpend','goldSpend','diamondSpend','pointEarnPerAmount','pointRedeemValue','maxRedeemPercent','referralInviterPoints','referralInviteePoints','reviewBurstLimit'];
    const before = await this.db.loyaltySetting.findUnique({ where: { id: 'default' } });
    const data: any = {};
    for (const key of fields) if (body[key] !== undefined) { const n = Number(body[key]); if (!Number.isSafeInteger(n) || n < 0 || (['pointEarnPerAmount','pointRedeemValue'].includes(key) && n < 1) || (key === 'maxRedeemPercent' && n > 100)) throw new BadRequestException(`${key} 設定不正確`); data[key] = n; }
    if (typeof body.autoUpgrade === 'boolean') data.autoUpgrade = body.autoUpgrade;
    const merged = { silverSpend: data.silverSpend ?? before?.silverSpend ?? 1000, goldSpend: data.goldSpend ?? before?.goldSpend ?? 5000, diamondSpend: data.diamondSpend ?? before?.diamondSpend ?? 20000 };
    if (merged.silverSpend > merged.goldSpend) throw new BadRequestException('銀卡門檻不可高於金卡');
    if (merged.goldSpend > merged.diamondSpend) throw new BadRequestException('金卡門檻不可高於鑽石卡');
    const result = await this.db.loyaltySetting.upsert({ where: { id: 'default' }, create: data, update: data });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'loyalty.settings.update', targetType: 'LoyaltySetting', targetId: 'default', after: result as any } }); return result;
  }
  @Get('referrals') async referrals(@Req() req: any) {
    await this.permissions.require(req.user, 'marketing', 'view');
    const rows = await this.db.referral.findMany({ orderBy: { createdAt: 'desc' }, take: 500 });
    const ids = Array.from(new Set(rows.flatMap((x: any) => [x.inviterId, x.inviteeId])));
    const users = await this.db.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, displayName: true } });
    return rows.map((x: any) => ({ ...x, inviter: users.find((u: any) => u.id === x.inviterId), invitee: users.find((u: any) => u.id === x.inviteeId) }));
  }
  @Post('recalculate-tiers') async recalculate(@Req() req: any) {
    await this.permissions.require(req.user, 'marketing', 'edit'); const settings = await this.db.loyaltySetting.findUnique({ where: { id: 'default' } });
    const members = await this.db.user.findMany({ where: { role: 'MEMBER', tierManuallySet: false }, select: { id: true } }); let changed = 0;
    for (const member of members) { const spend = await this.db.order.aggregate({ where: { userId: member.id, status: { notIn: ['CANCELLED'] } }, _sum: { paidAmount: true } }); const total = spend._sum.paidAmount || 0; const tier = total >= (settings?.diamondSpend ?? 20000) ? 'DIAMOND' : total >= (settings?.goldSpend ?? 5000) ? 'GOLD' : total >= (settings?.silverSpend ?? 1000) ? 'SILVER' : 'NORMAL'; const r = await this.db.user.updateMany({ where: { id: member.id, tierManuallySet: false, tier: { not: tier } }, data: { tier } }); changed += r.count; }
    return { scanned: members.length, changed };
  }
}

@Controller('admin/points')
@UseGuards(AuthGuard)
class AdminPointsController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Post(':userId/adjust') async adjust(@Req() req: any, @Param('userId') userId: string, @Body() body: any) {
    await this.permissions.require(req.user, 'finance', 'points_adjust'); const amount = Number(body.amount), reason = String(body.reason || '').trim();
    if (!Number.isSafeInteger(amount) || amount === 0 || Math.abs(amount) > 10000000 || !reason) throw new BadRequestException('點數調整資料不正確');
    return this.db.$transaction(async (tx: any) => { await tx.user.update({ where: { id: userId }, data: { updatedAt: new Date() } }); const user = await tx.user.findUnique({ where: { id: userId }, select: { points: true } }); if (!user) throw new NotFoundException('找不到會員'); const after = user.points + amount; if (after < 0) throw new BadRequestException('點數不足'); await tx.user.update({ where: { id: userId }, data: { points: after } }); const entry = await tx.pointsLedger.create({ data: { userId, amount, balanceBefore: user.points, balanceAfter: after, type: amount > 0 ? 'ADMIN_CREDIT' : 'ADMIN_DEBIT', source: reason } }); await tx.auditLog.create({ data: { actorId: req.user.id, action: 'points.adjust', targetType: 'User', targetId: userId, before: { points: user.points }, after: { points: after }, reason } }); return { entry, points: after }; });
  }
}

@Controller('chat')
@UseGuards(AuthGuard)
class ChatController {
  constructor(private db: PrismaService) {}
  private async participant(conversationId: string, userId: string) {
    const c = await this.db.chatConversation.findUnique({ where: { id: conversationId } });
    if (!c || (c.participantAId !== userId && c.participantBId !== userId)) throw new NotFoundException('找不到聊天室');
    return c;
  }
  @Get('unread-count') async unreadCount(@Req() req: any) { const count = await this.db.chatMessage.count({ where: { senderId: { not: req.user.id }, readAt: null, conversation: { OR: [{ participantAId: req.user.id }, { participantBId: req.user.id }] } } }); return { count }; }
  @Get('conversations') async conversations(@Req() req: any) {
    const uid = req.user.id;
    const rows = await this.db.chatConversation.findMany({ where: { OR: [{ participantAId: uid }, { participantBId: uid }] }, include: { messages: { orderBy: { createdAt: 'desc' }, take: 1 } }, orderBy: { updatedAt: 'desc' } });
    const otherIds = rows.map((x: any) => x.participantAId === uid ? x.participantBId : x.participantAId);
    const users = await this.db.user.findMany({ where: { id: { in: otherIds } }, select: { id: true, displayName: true, email: true, role: true, showOnlineStatus: true, showTypingStatus: true } });
    const unread = rows.length ? await this.db.chatMessage.groupBy({ by: ['conversationId'], where: { conversationId: { in: rows.map((x: any) => x.id) }, senderId: { not: uid }, readAt: null }, _count: { id: true } }) : [];
    if (req.user.role === 'MEMBER') for (const u of users as any[]) delete u.email;
    return rows.map((x: any) => ({ ...x, unreadCount: unread.find((u: any) => u.conversationId === x.id)?._count.id || 0, otherUser: users.find((u: any) => u.id === (x.participantAId === uid ? x.participantBId : x.participantAId)) }));
  }
  @Get('users') async users(@Req() req: any, @Query('q') query: string) { if (req.user.role === 'MEMBER') throw new ForbiddenException('請透過客服工單聯絡'); const q = String(query || '').trim(); if (q.length < 2) return []; return this.db.user.findMany({ where: { id: { not: req.user.id }, isActive: true, OR: [{ displayName: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }] }, select: { id: true, displayName: true, email: true, role: true }, take: 20 }); }
  @Post('conversations') async create(@Req() req: any, @Body() body: any) {
    if (req.user.role === 'MEMBER') throw new ForbiddenException('請透過客服工單聯絡');
    const otherId = String(body.userId || ''); if (!otherId || otherId === req.user.id) throw new BadRequestException('對話對象不正確');
    const other = await this.db.user.findFirst({ where: { id: otherId, isActive: true }, select: { id: true } }); if (!other) throw new NotFoundException('找不到對話對象');
    const [a,b] = [req.user.id, otherId].sort();
    return this.db.chatConversation.upsert({ where: { participantAId_participantBId: { participantAId: a, participantBId: b } }, create: { participantAId: a, participantBId: b }, update: {} });
  }
  @Get('conversations/:id/messages') async messages(@Req() req: any, @Param('id') id: string) {
    await this.participant(id, req.user.id);
    return this.db.chatMessage.findMany({ where: { conversationId: id }, orderBy: { createdAt: 'asc' }, take: 300 });
  }
  @Post('conversations/:id/messages') async send(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    const c = await this.participant(id, req.user.id), text = String(body.body || '').trim();
    if (!text || text.length > 3000) throw new BadRequestException('訊息須為 1 至 3000 字');
    const message = await this.db.$transaction(async (tx: any) => {
      const m = await tx.chatMessage.create({ data: { conversationId: id, senderId: req.user.id, body: text } });
      await tx.chatConversation.update({ where: { id }, data: { updatedAt: new Date() } });
      const recipientId = c.participantAId === req.user.id ? c.participantBId : c.participantAId;
      await tx.userNotification.create({ data: { userId: recipientId, type: 'CHAT_MESSAGE', title: '收到新訊息', body: text.slice(0,120), targetUrl: `/account/chat?conversation=${id}` } });
      return m;
    }); return message;
  }
  @Patch('messages/:id') async edit(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    const m = await this.db.chatMessage.findUnique({ where: { id } }); if (!m || m.senderId !== req.user.id || m.deletedAt) throw new NotFoundException('找不到可編輯的訊息');
    const text = String(body.body || '').trim(); if (!text || text.length > 3000) throw new BadRequestException('訊息須為 1 至 3000 字');
    return this.db.chatMessage.update({ where: { id }, data: { body: text, editedAt: new Date() } });
  }
  @Delete('messages/:id') async remove(@Req() req: any, @Param('id') id: string) {
    const m = await this.db.chatMessage.findUnique({ where: { id } }); if (!m || m.senderId !== req.user.id || m.deletedAt) throw new NotFoundException('找不到可刪除的訊息');
    return this.db.chatMessage.update({ where: { id }, data: { body: '此訊息已由發送者刪除', deletedAt: new Date() } });
  }
  @Post('conversations/:id/read') async read(@Req() req: any, @Param('id') id: string) {
    await this.participant(id, req.user.id); const me = await this.db.user.findUnique({ where: { id: req.user.id }, select: { showReadReceipts: true } }); if (!me?.showReadReceipts) return { updated: 0, hidden: true }; const result = await this.db.chatMessage.updateMany({ where: { conversationId: id, senderId: { not: req.user.id }, readAt: null }, data: { readAt: new Date() } }); return { updated: result.count, hidden: false };
  }
  @Get('conversations/:id/presence') async getPresence(@Req() req: any, @Param('id') id: string) { const c = await this.participant(id, req.user.id); const otherId = c.participantAId === req.user.id ? c.participantBId : c.participantAId; const other = await this.db.user.findUnique({ where: { id: otherId }, select: { showTypingStatus: true, showOnlineStatus: true } }); const p = await this.db.chatPresence.findUnique({ where: { conversationId_userId: { conversationId: id, userId: otherId } } }); const now = new Date(); return { typing: Boolean(other?.showTypingStatus && p?.typingUntil && p.typingUntil > now), online: Boolean(other?.showOnlineStatus && p?.onlineUntil && p.onlineUntil > now) }; }
  @Post('conversations/:id/presence') async presence(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    await this.participant(id, req.user.id); const typing = Boolean(body.typing), now = Date.now();
    return this.db.chatPresence.upsert({ where: { conversationId_userId: { conversationId: id, userId: req.user.id } }, create: { conversationId: id, userId: req.user.id, typingUntil: typing ? new Date(now + 5000) : null, onlineUntil: new Date(now + 15000) }, update: { typingUntil: typing ? new Date(now + 5000) : null, onlineUntil: new Date(now + 15000) } });
  }
  @Get('search') async search(@Req() req: any, @Query('q') query: string, @Query('conversationId') conversationIdQuery: string) {
    const q = String(query || '').trim(); if (q.length < 2) throw new BadRequestException('搜尋至少輸入 2 個字');
    const conversationId = String(conversationIdQuery || '');
    let ids: string[];
    if (conversationId) { await this.participant(conversationId, req.user.id); ids = [conversationId]; }
    else { const cs = await this.db.chatConversation.findMany({ where: { OR: [{ participantAId: req.user.id }, { participantBId: req.user.id }] }, select: { id: true } }); ids = cs.map((x: any) => x.id); }
    if (!ids.length) return [];
    return this.db.chatMessage.findMany({ where: { conversationId: { in: ids }, body: { contains: q, mode: 'insensitive' }, deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, conversationId: true, senderId: true, body: true, createdAt: true } });
  }
  @Get('preferences') async preferences(@Req() req: any) { return this.db.user.findUnique({ where: { id: req.user.id }, select: { showReadReceipts: true, showTypingStatus: true, showOnlineStatus: true } }); }
  @Patch('preferences') async updatePreferences(@Req() req: any, @Body() body: any) {
    const data: any = {}; for (const key of ['showReadReceipts','showTypingStatus','showOnlineStatus']) if (typeof body[key] === 'boolean') data[key] = body[key];
    return this.db.user.update({ where: { id: req.user.id }, data, select: { showReadReceipts: true, showTypingStatus: true, showOnlineStatus: true } });
  }
}
@Controller('notifications')
@UseGuards(AuthGuard)
class NotificationsController {
  constructor(private db: PrismaService) {}
  @Get('unread-count') async unreadCount(@Req() req: any) { return { count: await this.db.userNotification.count({ where: { userId: req.user.id, readAt: null } }) }; }
  @Get() async list(@Req() req: any) { return this.db.userNotification.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, take: 100 }); }
  @Post(':id/read') async markRead(@Req() req: any, @Param('id') id: string) { const r = await this.db.userNotification.updateMany({ where: { id, userId: req.user.id, readAt: null }, data: { readAt: new Date() } }); return { updated: r.count }; }
}


@Controller('admin/email')
@UseGuards(AuthGuard)
class AdminEmailController {
  constructor(private email: EmailService, private db: PrismaService) {}
  @Post('test') async test(@Req() req: any) {
    if (req.user.role !== 'OWNER') throw new ForbiddenException('只有最高管理員可以測試郵件設定');
    const result = await this.email.sendTest(req.user.email);
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'email.test', targetType: 'Email', targetId: req.user.email, after: { accepted: result.accepted } } });
    return { message: '測試郵件已送出，請檢查管理員信箱', accepted: result.accepted };
  }
}

const PAY_FIELDS = ['bankName','bankCode','bankAccount','bankHolder','cashNote'] as const;
async function shopSettings(db: any) {
  const row = await db.shopSetting.findUnique({ where: { id: 'default' } });
  return { paymentTimeoutHours: row?.paymentTimeoutHours ?? 5, extendHours: row?.extendHours ?? 5, ...Object.fromEntries(PAY_FIELDS.map(k => [k, row?.[k] ?? ''])), payAccounts: (row?.payAccounts ?? []) as any[] };
}

@Controller('admin/shop-settings')
@UseGuards(AuthGuard)
class AdminShopSettingsController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async get(@Req() req: any) { await this.permissions.require(req.user, 'settings', 'view'); return shopSettings(this.db); }
  @Patch() async set(@Req() req: any, @Body() body: any) {
    await this.permissions.require(req.user, 'settings', 'edit');
    const data: any = {};
    if (body.paymentTimeoutHours !== undefined) {
      const hours = Number(body.paymentTimeoutHours);
      if (!Number.isSafeInteger(hours) || hours < 1 || hours > 168) throw new BadRequestException('付款逾時須為 1 至 168 小時');
      data.paymentTimeoutHours = hours;
    }
    if (body.extendHours !== undefined) {
      const hours = Number(body.extendHours);
      if (!Number.isSafeInteger(hours) || hours < 1 || hours > 168) throw new BadRequestException('每次延長須為 1 至 168 小時');
      data.extendHours = hours;
    }
    if (body.payAccounts !== undefined) {
      if (!Array.isArray(body.payAccounts) || body.payAccounts.length > 20) throw new BadRequestException('收款帳戶最多 20 個');
      data.payAccounts = body.payAccounts.map((x: any) => {
        const row: any = { type: x?.type === 'CARDLESS' ? 'CARDLESS' : 'BANK' };
        for (const k of ['bankName','bankCode','account','holder']) row[k] = String(x?.[k] ?? '').trim().slice(0, 60);
        if (!row.account) throw new BadRequestException('每個收款帳戶都要填帳號');
        return row;
      });
    }
    for (const k of PAY_FIELDS) if (body[k] !== undefined) data[k] = String(body[k]).trim().slice(0, 500);
    await this.db.shopSetting.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'shop.settings', targetType: 'ShopSetting', targetId: 'default', after: data } });
    return shopSettings(this.db);
  }
}

@Injectable()
class OrderSweeper {
  private timer?: NodeJS.Timeout;
  private busy = false;
  constructor(private db: PrismaService) {}
  onApplicationBootstrap() {
    this.timer = setInterval(async () => {
      if (this.busy) return;
      this.busy = true;
      try { await sweepOrders(this.db); await drawDueRaffles(this.db); } catch (e) { console.error('order sweep failed', e); } finally { this.busy = false; }
    }, 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
}

@Controller('raffles')
@UseGuards(AuthGuard)
class RafflesController {
  constructor(private db: PrismaService) {}
  @Get() async list(@Req() req: any) {
    const rows = await this.db.raffle.findMany({ include: { entries: { where: { userId: req.user.id } } }, orderBy: { createdAt: 'desc' }, take: 50 });
    return rows.map(({ entries, ...r }: any) => ({ ...r, mine: entries.length, won: entries.filter((e: any) => e.won).length }));
  }
  @Post(':id/enter') async enter(@Req() req: any, @Param('id') id: string) {
    await assertFeature(this.db, 'marketing.promotions', 'marketing');
    return this.db.$transaction(async (tx: any) => {
      await tx.user.update({ where: { id: req.user.id }, data: { updatedAt: new Date() } });
      const raffle = await tx.raffle.findUnique({ where: { id } });
      if (!raffle || raffle.drawnAt || raffle.closesAt <= new Date()) throw new BadRequestException('抽獎不存在或已截止');
      if (await tx.raffleEntry.count({ where: { raffleId: id, userId: req.user.id } }) >= raffle.perUserLimit) throw new BadRequestException('你已達參加上限');
      return tx.raffleEntry.create({ data: { raffleId: id, userId: req.user.id } });
    });
  }
}

@Controller('admin/raffles')
@UseGuards(AuthGuard)
class AdminRafflesController {
  constructor(private db: PrismaService, private permissions: PermissionService) {}
  @Get() async list(@Req() req: any) {
    await this.permissions.require(req.user, 'marketing', 'view');
    const rows = await this.db.raffle.findMany({ include: { entries: true }, orderBy: { createdAt: 'desc' } });
    const users = await this.db.user.findMany({ where: { id: { in: rows.flatMap((r: any) => r.entries.filter((e: any) => e.won).map((e: any) => e.userId)) } }, select: { id: true, email: true, displayName: true, discordId: true } });
    return rows.map(({ entries, ...r }: any) => ({ ...r, entryCount: entries.length, winners: entries.filter((e: any) => e.won).map((e: any) => ({ ...e, user: users.find((u: any) => u.id === e.userId) })) }));
  }
  @Post() async create(@Req() req: any, @Body() body: any) {
    await this.permissions.require(req.user, 'marketing', 'edit');
    const title = String(body.title || '').trim(), prize = String(body.prize || '').trim();
    const quantity = Number(body.quantity), perUserLimit = Number(body.perUserLimit || 1);
    const closesAt = new Date(body.closesAt), drawAt = new Date(body.drawAt);
    if (!title || !prize || !Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(perUserLimit) || perUserLimit < 1 || perUserLimit > 100) throw new BadRequestException('抽獎資料不正確');
    if (!(closesAt.getTime() > Date.now()) || !(drawAt >= closesAt)) throw new BadRequestException('截止時間須晚於現在，開獎時間不可早於截止時間');
    const raffle = await this.db.raffle.create({ data: { title, prize, quantity, perUserLimit, closesAt, drawAt } });
    await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'raffle.create', targetType: 'Raffle', targetId: raffle.id } });
    return raffle;
  }
  @Patch('entries/:id/delivered') async delivered(@Req() req: any, @Param('id') id: string) {
    await this.permissions.require(req.user, 'marketing', 'edit');
    const done = await this.db.raffleEntry.updateMany({ where: { id, won: true, deliveredAt: null }, data: { deliveredAt: new Date() } });
    if (done.count) await this.db.auditLog.create({ data: { actorId: req.user.id, action: 'raffle.delivered', targetType: 'RaffleEntry', targetId: id } });
    return { updated: done.count };
  }
}

@Module({ imports: [JwtModule.register({ secret: JWT_SECRET, signOptions: { expiresIn: '2h', issuer: JWT_ISSUER, audience: JWT_AUDIENCE }, verifyOptions: { issuer: JWT_ISSUER, audience: JWT_AUDIENCE } })], controllers: [HealthController, AuthController, MeController, ProductsController, FeaturesController, OrdersController, OrderLifecycleController, TopUpsController, AdminTopUpsController, AdminRefundsController, AdminOrderDeadlineController, AdminOrdersController, AdminPaymentsController, AdminBalancesController, AdminSuppliersController, AdminPurchaseOrdersController, AccountStockController, AdminDeliveriesController, MemberDeliveriesController, TicketsController, AdminTicketsController, DiscordInboundController, DiscordOutboxController, AdminStaffController, AdminPayrollController, AdminServiceFeesController, AdminAnalyticsController, AdminCouponsController, MemberCouponsController, AdminMembersController, AdminAuditController, MemberReviewsController, PublicReviewsController, AdminReviewsController, LoyaltyController, AdminLoyaltyController, AdminPointsController, ChatController, NotificationsController, AdminEmailController, AdminShopSettingsController, AdminRolesController, RafflesController, AdminRafflesController], providers: [OrderSweeper, PrismaService, AuthGuard, PermissionService, EmailService] })
export class AppModule {}
