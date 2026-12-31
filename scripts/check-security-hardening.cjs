const fs = require('fs');
const api = fs.readFileSync('apps/api/src/main.ts', 'utf8');
const web = fs.readFileSync('apps/web/next.config.js', 'utf8');
const checks = [
  ['API restrictive CSP', api.includes("default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" )],
  ['API request body limits', api.includes("app.useBodyParser('json', { limit: '1mb' })") && api.includes("app.useBodyParser('urlencoded', { limit: '32kb', extended: false })")],
  ['API CORS credentials disabled', api.includes('credentials: false')],
  ['API production HSTS', api.includes("Strict-Transport-Security") && api.includes("process.env.NODE_ENV === 'production'")],
  ['Web anti-framing and MIME headers', web.includes("X-Frame-Options") && web.includes("X-Content-Type-Options")],
  ['Web powered-by header disabled', web.includes('poweredByHeader: false')],
  ['Web production HSTS', web.includes("Strict-Transport-Security") && web.includes("process.env.NODE_ENV === 'production'")]
];
let failed = 0;
for (const [name, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failed++; }
if (failed) process.exit(1);
console.log(`Security hardening structural checks passed: ${checks.length}.`);
