const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const roots = ['apps', 'packages'];
const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (/\.(ts|tsx)$/.test(file)) files.push(file);
  }
}
for (const root of roots) if (fs.existsSync(root)) walk(root);
const errors = [];
for (const file of files) {
  const result = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      experimentalDecorators: true,
      emitDecoratorMetadata: true,
      jsx: ts.JsxEmit.ReactJSX
    },
    reportDiagnostics: true
  });
  for (const diagnostic of result.diagnostics || []) {
    if (diagnostic.category === ts.DiagnosticCategory.Error) {
      errors.push(`${file}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`);
    }
  }
}
console.log(`Checked ${files.length} TypeScript files; syntax errors: ${errors.length}`);
if (errors.length) {
  for (const error of errors) console.error(error);
  process.exitCode = 1;
}
