// 發貨：通知廠商、帳密加密保存
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { BadRequestException } from '@nestjs/common';

const key = () => {
  const secret = process.env.DELIVERY_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new BadRequestException('尚未設定 DELIVERY_SECRET 或 JWT_SECRET');
  return createHash('sha256').update(secret).digest();
};
export function seal(data: object) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
export function unseal(text: string) {
  const raw = Buffer.from(text, 'base64'), d = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8'));
}
export async function notifySupplier(url: string, content: string) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content, allowed_mentions: { parse: [] } }), redirect: 'error', signal: AbortSignal.timeout(10000) })
    .catch(() => null);
  if (!res?.ok) throw new BadRequestException('廠商通知發送失敗，請檢查連結');
}
