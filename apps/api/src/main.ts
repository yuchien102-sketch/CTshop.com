import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './modules';

function installSecurityMiddleware(app: any) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const policies = [
    { name: 'auth-login', match: (path: string, method: string) => method === 'POST' && path.endsWith('/auth/login'), limit: 8, windowMs: 60_000 },
    { name: 'auth-register', match: (path: string, method: string) => method === 'POST' && path.endsWith('/auth/register'), limit: 4, windowMs: 60 * 60_000 },
    { name: 'coupon-validate', match: (path: string, method: string) => method === 'POST' && path.endsWith('/coupons/validate'), limit: 20, windowMs: 60_000 },
    { name: 'payment-proof', match: (path: string, method: string) => method === 'POST' && /\/orders\/[^/]+\/(payments|cash-deposit-submit)$/.test(path), limit: 10, windowMs: 10 * 60_000 },
    { name: 'api-general', match: (path: string) => path.startsWith('/api/'), limit: 600, windowMs: 60_000 }
  ];
  app.use((req: any, res: any, next: any) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('Origin-Agent-Cluster', '?1');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader('Cache-Control', 'no-store');
    res.removeHeader('X-Powered-By');
    // Express 路由不分大小寫、也接受結尾斜線，比對前要先正規化，否則限流會被整個繞過
    const path = String(req.path || req.url || '').split('?')[0].toLowerCase().replace(/\/{2,}/g, '/').replace(/(.)\/+$/, '$1');
    const policy = policies.find(p => p.match(path, req.method));
    if (!policy) return next();
    const trustProxy = process.env.TRUST_PROXY === 'true';
    const forwarded = trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',').pop()!.trim() : '';
    const cf = process.env.TRUST_CF === 'true' ? String(req.headers['cf-connecting-ip'] || '') : '';
    // Railway 邊緣節點會覆寫 X-Real-IP；只在 Railway 上相信它
    const real = trustProxy && process.env.RAILWAY_ENVIRONMENT_ID ? String(req.headers['x-real-ip'] || '') : '';
    const ip = String(cf || real || forwarded || req.socket?.remoteAddress || 'unknown').slice(0, 80);
    const key = `${policy.name}:${ip}`;
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) bucket = { count: 0, resetAt: now + policy.windowMs };
    bucket.count += 1;
    buckets.set(key, bucket);
    res.setHeader('RateLimit-Limit', String(policy.limit));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, policy.limit - bucket.count)));
    res.setHeader('RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));
    if (bucket.count > policy.limit) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      return res.status(429).json({ statusCode: 429, message: '操作過於頻繁，請稍後再試' });
    }
    if (buckets.size > 10_000) {
      for (const [entryKey, value] of buckets) if (value.resetAt <= now) buckets.delete(entryKey);
      if (buckets.size > 50_000) {
        const excess = buckets.size - 50_000;
        let removed = 0;
        for (const entryKey of buckets.keys()) { buckets.delete(entryKey); if (++removed >= excess) break; }
      }
    }
    next();
  });
}

async function bootstrap() {
  const production = process.env.NODE_ENV === 'production';
  if (production && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) throw new Error('Production requires JWT_SECRET with at least 32 characters');
  if (production && !process.env.CORS_ORIGIN) throw new Error('Production requires an explicit CORS_ORIGIN');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { limit: '32kb', extended: false });
  installSecurityMiddleware(app);
  const origins = (process.env.CORS_ORIGIN || 'http://localhost:3000').split(',').map((x: string) => x.trim()).filter(Boolean);
  if (origins.includes('*') && production) throw new Error('Wildcard CORS is not allowed in production');
  app.enableCors({ origin: origins, credentials: false, methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization'], maxAge: 600 });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidUnknownValues: true }));
  app.enableShutdownHooks();
  await app.listen(process.env.PORT || 4000);
}
bootstrap();
