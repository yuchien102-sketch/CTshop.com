const fs = require('fs');
const path = require('path');
const required = [
  'package.json', 'README.md', 'prisma/schema.prisma', 'apps/api/src/main.ts',
  'apps/api/src/modules.ts', 'apps/web/package.json', 'apps/api/package.json',
  'apps/api/Dockerfile', 'apps/web/Dockerfile', 'compose.production.yml',
  'scripts/validate-env.cjs', 'scripts/db-backup.sh', 'scripts/db-restore.sh',
  'scripts/check-migration.cjs', 'prisma/migrations/20261214130000_init/migration.sql'
];
const missing = required.filter(file => !fs.existsSync(path.resolve(file)));
const schema = fs.readFileSync('prisma/schema.prisma', 'utf8');
const modules = fs.readFileSync('apps/api/src/modules.ts', 'utf8');
const checks = [
  ['PostgreSQL datasource', /provider\s*=\s*"postgresql"/.test(schema)],
  ['User model', /model User\s*\{/.test(schema)],
  ['Order model', /model Order\s*\{/.test(schema)],
  ['Payment model', /model Payment\s*\{/.test(schema)],
  ['Points ledger model', /model PointsLedger\s*\{/.test(schema)],
  ['Health readiness endpoint', /@Get\('ready'\)/.test(modules)],
  ['Production JWT secret guard', /Production requires JWT_SECRET/.test(fs.readFileSync('apps/api/src/main.ts', 'utf8'))],
  ['Transaction safety checks', fs.existsSync('scripts/check-transaction-safety.cjs')]
];
let failed = missing.length;
for (const file of missing) console.error(`FAIL missing ${file}`);
for (const [name, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failed++; }
if (!fs.existsSync('prisma/migrations/migration_lock.toml')) console.warn('WARN Prisma migration history has no migration_lock.toml.');
if (!fs.existsSync('prisma/migrations/20261214130000_init/migration.sql')) console.error('FAIL reviewed initial migration is missing');
if (failed) process.exit(1);
console.log(`Release preflight passed: ${checks.length} structural checks.`);
