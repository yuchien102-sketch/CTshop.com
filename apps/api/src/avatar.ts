// 客人頭像：有綁 Discord 用 Discord 頭像，否則用 Email 的 Gravatar
import { createHash } from 'crypto';

export const isDiscordId = (v: string) => /^\d{17,20}$/.test(v);
const cache = new Map<string, { url: string; until: number }>();

async function discordAvatar(id: string) {
  const hit = cache.get(id);
  if (hit && hit.until > Date.now()) return hit.url;
  let url = `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(id) >> BigInt(22)) % BigInt(6))}.png`;
  let ttl = 5 * 60_000;
  const token = process.env.DISCORD_BOT_TOKEN;
  if (token) {
    const res = await fetch(`https://discord.com/api/v10/users/${id}`, { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(3000) }).catch(() => null);
    if (res?.ok) {
      const hash = ((await res.json().catch(() => null)) as any)?.avatar;
      if (hash) url = `https://cdn.discordapp.com/avatars/${id}/${hash}.png?size=96`;
      ttl = 60 * 60_000;
    }
  }
  cache.set(id, { url, until: Date.now() + ttl });
  return url;
}
/** 沒有 Gravatar 的信箱會回 404，前端改顯示名稱第一個字 */
export async function avatarUrl(user: { email: string; discordId?: string | null }) {
  if (user.discordId && isDiscordId(user.discordId)) return discordAvatar(user.discordId);
  const hash = createHash('sha256').update(user.email.trim().toLowerCase()).digest('hex');
  return `https://gravatar.com/avatar/${hash}?s=96&d=404`;
}
export async function withAvatar<T extends { email: string; discordId?: string | null }>(user: T) {
  return { ...user, avatarUrl: await avatarUrl(user) };
}
