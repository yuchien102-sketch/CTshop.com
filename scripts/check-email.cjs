const fs = require('node:fs');
const api = fs.readFileSync('apps/api/src/email.service.ts', 'utf8');
const envExample = fs.readFileSync('.env.example', 'utf8');
const modules = fs.readFileSync('apps/api/src/modules.ts', 'utf8');
const settings = fs.readFileSync('apps/web/app/admin/settings/page.tsx', 'utf8');
const pkg = JSON.parse(fs.readFileSync('apps/api/package.json', 'utf8'));
const checks = [
  ['Gmail SMTP host configurable', api.includes('SMTP_HOST') && envExample.includes('SMTP_HOST=smtp.gmail.com')],
  ['SMTP TLS and bounded timeouts', api.includes('requireTLS: port === 587') && api.includes('connectionTimeout: 10000')],
  ['No normal Gmail password hardcoded', !/password\s*[:=]\s*['"][^'"]+@gmail/i.test(api)],
  ['Test endpoint is owner-only', modules.includes("if (req.user.role !== 'OWNER')")],
  ['Test email is sent to authenticated owner', modules.includes('this.email.sendTest(req.user.email)')],
  ['Test email is auditable', modules.includes("action: 'email.test'")],
  ['Admin settings exposes test action', settings.includes('/admin/email/test')],
  ['Nodemailer runtime dependency declared', Boolean(pkg.dependencies && pkg.dependencies.nodemailer)]
];
for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
if (checks.some(([, ok]) => !ok)) process.exit(1);
console.log(`Email integration structural checks passed: ${checks.length}.`);
