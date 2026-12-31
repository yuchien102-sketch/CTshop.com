const fs = require('fs');
const source = fs.readFileSync('apps/api/src/modules.ts', 'utf8');
const checks = [
  ['payment review uses conditional claim', /payment\.updateMany\(\{ where: \{ id, status: \{ in: \['REVIEWING','PENDING'\] \} \}/],
  ['refund review uses conditional claim', /refund\.updateMany\(\{ where: \{ id, status: 'REVIEWING' \}/],
  ['refund amount is bounded by paid amount', /paidAmount: \{ gte: refund\.amount \}/],
  ['top-up review uses conditional claim', /topUpRequest\.updateMany\(\{ where: \{ id, status: 'REVIEWING' \}/],
  ['delivery uses transactional order-state claim', /order\.updateMany\(\{ where: \{ id: orderId, status: \{ in: \['PAID','PURCHASING','SUPPLIER_PROCESSING','VERIFYING','WAITING_DELIVERY'\] \}/],
  ['order cancellation uses compare-and-set', /order\.updateMany\(\{ where: \{ id, status: current\.status \}/],
  ['Discord outbox uses conditional claim', /discordOutbox\.updateMany\(\{ where: \{ id: item\.id, attempts: \{ lt: 8 \}/],
  ['Discord outbox has bounded HTTP timeout', /AbortSignal\.timeout\(10000\)/],
  ['Discord outbox sends stable nonce', /nonce: item\.id, enforce_nonce: true/]
];
let failed = 0;
for (const [name, pattern] of checks) {
  const ok = pattern.test(source);
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'} ${name}\n`);
  if (!ok) failed++;
}
if (failed) process.exit(1);
process.stdout.write(`Transaction safety checks passed: ${checks.length}\n`);
