// Production-safe seed (no tsx needed). Run: node prisma/seed.cjs
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const prisma = new PrismaClient();
async function main() {
  const category = await prisma.category.upsert({ where: { slug: 'game-currency' }, update: { name: '遊戲幣' }, create: { slug: 'game-currency', name: '遊戲幣' } });
  const items = [
    { code: 'DF-001', name: '三角洲行動｜遊戲幣補給', price: 120, stock: 28, categoryId: category.id, isPublished: true },
    { code: 'DF-002', name: '三角洲行動｜帳號服務', price: 350, stock: 8, categoryId: category.id, isPublished: true },
    { code: 'DF-003', name: '三角洲行動｜代肝服務', price: 200, stock: 99, categoryId: category.id, isPublished: true }
  ];
  for (const item of items) await prisma.product.upsert({ where: { code: item.code }, update: {}, create: item });
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (email && password.length >= 14) {
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.user.upsert({ where: { email }, update: {}, create: { email, passwordHash, displayName: '最高管理員', role: 'OWNER' } });
    console.log('Owner account ensured: ' + email);
  } else {
    console.log('Owner not created: set ADMIN_EMAIL and ADMIN_PASSWORD (14+ chars).');
  }
  console.log('Catalog seeded. Payments and purchases remain simulated.');
}
main().catch(e => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
