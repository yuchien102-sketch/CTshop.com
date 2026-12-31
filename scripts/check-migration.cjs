const fs = require('fs');
const path = require('path');
const schema = fs.readFileSync(path.resolve('prisma/schema.prisma'), 'utf8');
const migrationPath = path.resolve('prisma/migrations/20261214130000_init/migration.sql');
if (!fs.existsSync(migrationPath)) {
  console.error('FAIL initial migration is missing');
  process.exit(1);
}
const sql = fs.readdirSync('prisma/migrations').sort().map(d => path.resolve('prisma/migrations', d, 'migration.sql')).filter(f => fs.existsSync(f)).map(f => fs.readFileSync(f, 'utf8')).join('\n');
const scalarTypes = new Set(['String', 'Int', 'Boolean', 'DateTime', 'Float', 'Json', 'UserRole', 'OrderStatus', 'AutomationMode', 'InventoryMode', 'PaymentMethod', 'PaymentStatus']);
const modelMatches = [...schema.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n?\}/g)];
const missing = [];
const models = [];
for (const match of modelMatches) {
  const model = match[1];
  const body = match[2];
  const tableMatch = sql.match(new RegExp(`CREATE TABLE \\"${model}\\" \\(([\\s\\S]*?)\\n\\);`));
  if (!tableMatch) {
    missing.push(`${model}: table`);
    continue;
  }
  const sqlBody = tableMatch[1];
  const fields = [...body.matchAll(/(?:^|\s)([A-Za-z_][A-Za-z0-9_]*)\s+(String|Int|Boolean|DateTime|Float|Json|UserRole|OrderStatus|AutomationMode|InventoryMode|PaymentMethod|PaymentStatus)(?:\?)?(?=\s|$)/g)];
  for (const field of fields) {
    const name = field[1];
    if (!new RegExp(`\\"${name}\\"\\s`).test(sqlBody) && !sql.includes(`ALTER TABLE "${model}" ADD COLUMN "${name}"`)) missing.push(`${model}.${name}: column`);
  }
  models.push(model);
}
const expectedForeignKeys = [...schema.matchAll(/@relation\([^)]*fields:\s*\[([^\]]+)\]/g)].flatMap(m => m[1].split(',').map(x => x.trim()));
for (const field of expectedForeignKeys) {
  if (!sql.includes(`FOREIGN KEY ("${field}")`)) missing.push(`${field}: foreign key`);
}
const expectedUnique = [...schema.matchAll(/@@unique\(\[([^\]]+)\]\)/g)].map(m => m[1].split(',').map(x => x.trim()));
for (const fields of expectedUnique) {
  if (!sql.includes(`(${fields.map(x => `"${x}"`).join(', ')})`)) missing.push(`unique(${fields.join(', ')})`);
}
const expectedIndexes = [...schema.matchAll(/@@index\(\[([^\]]+)\]\)/g)].map(m => m[1].split(',').map(x => x.trim()));
for (const fields of expectedIndexes) {
  if (!sql.includes(`(${fields.map(x => `"${x}"`).join(', ')})`)) missing.push(`index(${fields.join(', ')})`);
}
if (missing.length) {
  for (const item of missing) console.error(`FAIL ${item}`);
  process.exit(1);
}
console.log(`PASS initial migration covers ${models.length} Prisma models, scalar columns, relations, unique constraints, and indexes.`);
