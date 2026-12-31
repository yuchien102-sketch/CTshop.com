const fs = require('fs');
const path = require('path');
const file = path.resolve(process.cwd(), '.env');
const parsed = {};
if (fs.existsSync(file)) {
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || match[1].startsWith('#')) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    parsed[match[1]] = value;
  }
}
const env = { ...parsed, ...process.env };
const production = env.NODE_ENV === 'production';
const errors = [];
const warnings = [];
if (!env.DATABASE_URL || !/^postgres(ql)?:\/\//.test(env.DATABASE_URL)) errors.push('DATABASE_URL 必須是 PostgreSQL 連線字串');
if (!env.JWT_SECRET || env.JWT_SECRET.length < 32 || /replace-with|change-me|example/i.test(env.JWT_SECRET)) {
  if (production) errors.push('正式環境 JWT_SECRET 必須是至少 32 字元的隨機密鑰');
  else warnings.push('JWT_SECRET 尚未設定為正式長度的隨機值');
}
if (production) {
  if (!env.CORS_ORIGIN) errors.push('正式環境必須設定 CORS_ORIGIN');
  else if (env.CORS_ORIGIN.split(',').some(x => !/^https:\/\//i.test(x.trim()))) errors.push('正式環境 CORS_ORIGIN 僅允許 HTTPS 網址');
  if (!env.NEXT_PUBLIC_API_URL || !/^https:\/\//i.test(env.NEXT_PUBLIC_API_URL)) errors.push('正式環境 NEXT_PUBLIC_API_URL 必須使用 HTTPS');
  if (env.CORS_ORIGIN && env.CORS_ORIGIN.includes('*')) errors.push('正式環境不可使用萬用 CORS');
  if (env.APP_MODE !== 'production') warnings.push('APP_MODE 未設為 production；付款仍維持模擬模式，請勿對外收款');
  if (!env.TRUST_PROXY) warnings.push('若 API 位於反向代理後，需依實際拓樸設定 TRUST_PROXY=true，並限制代理來源');
}
if (!production && !env.ADMIN_EMAIL) warnings.push('尚未設定 ADMIN_EMAIL；執行 seed 時不會建立最高管理員');
const smtpValues = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'];
const smtpConfigured = smtpValues.filter(key => Boolean(env[key]));
if (smtpConfigured.length > 0 && smtpConfigured.length < smtpValues.length) errors.push('SMTP 設定不完整；請同時設定 SMTP_HOST、SMTP_PORT、SMTP_USER、SMTP_PASS、MAIL_FROM，或全部留空');
if (env.SMTP_PORT && (!/^\d+$/.test(env.SMTP_PORT) || Number(env.SMTP_PORT) < 1 || Number(env.SMTP_PORT) > 65535)) errors.push('SMTP_PORT 必須是有效連接埠');
if (env.SMTP_HOST && env.SMTP_HOST.toLowerCase() === 'smtp.gmail.com' && env.SMTP_PORT && !['465', '587'].includes(env.SMTP_PORT)) errors.push('Gmail SMTP 請使用 465 或 587 連接埠');
for (const warning of warnings) console.warn(`WARN ${warning}`);
for (const error of errors) console.error(`ERROR ${error}`);
if (errors.length) process.exit(1);
console.log(`Environment validation passed (${production ? 'production' : 'development'}).`);
