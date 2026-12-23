import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const output = 'docs/expanded-audit-inventory.ar.md';
const walk = directory => fs.readdirSync(directory, { withFileTypes: true })
  .flatMap(entry => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : walk(file);
    return [file];
  });
const slash = file => file.replaceAll('\\', '/');
const files = walk(path.join(root, 'src'))
  .filter(file => /\.tsx?$/.test(file) && !/\.(test|spec)\./.test(file))
  .map(file => slash(path.relative(root, file))).sort();
const migrations = walk(path.join(root, 'supabase', 'migrations'))
  .filter(file => file.endsWith('.sql'))
  .map(file => slash(path.relative(root, file))).sort();
const interactiveTags = new Set(['button', 'input', 'select', 'textarea', 'a', 'form', 'dialog', 'summary']);
const escape = value => value.replaceAll('|', '\\|').replaceAll('\n', ' ');
const link = (file, line = 1) => {
  const relative = path.posix.relative('docs', file);
  return `[${path.posix.basename(file)}](${relative}#L${line})`;
};
const rows = [];
for (const file of files) {
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'),
    ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const controls = [];
  const exports = [];
  const lineOf = node => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const visit = node => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source);
      const attributes = node.attributes.properties.filter(ts.isJsxAttribute).map(a => a.name.getText(source));
      const handlers = attributes.filter(name => /^on[A-Z]/.test(name));
      if (interactiveTags.has(tag) || handlers.length || /Dialog|Modal|Drawer|Popover|Dropdown|Tooltip/.test(tag)
        || attributes.includes('role') || attributes.includes('tabIndex')) {
        controls.push(`${tag}${handlers.length ? ':' + handlers.join(',') : ''}@${lineOf(node)}`);
      }
    }
    if ((ts.isFunctionDeclaration(node) || ts.isVariableStatement(node) || ts.isInterfaceDeclaration(node)
      || ts.isTypeAliasDeclaration(node) || ts.isClassDeclaration(node))
      && node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) {
      if (ts.isVariableStatement(node)) {
        for (const declaration of node.declarationList.declarations) exports.push(`${declaration.name.getText(source)}@${lineOf(declaration)}`);
      } else if (node.name) exports.push(`${node.name.text}@${lineOf(node)}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  rows.push(`| ${link(file)} | ${escape(exports.join('، ') || '—')} | ${escape(controls.join('، ') || '—')} | معلق | معلق | ملاحظات ومراجعة مطلوبة |`);
}
const header = `# سجل تغطية التدقيق الموسع

جرد مولّد من ملفات الإنتاج الحالية. يعرض مواضع العناصر التفاعلية والتصديرات التي يمكن كشفها ساكناً. أرقام الأسطر للرجوع إلى المصدر. لا تعني مشاهدة عنصر في الجرد أنه خضع للتدقيق.

- ملفات TypeScript للإنتاج ${files.length}
- ترحيلات SQL ${migrations.length}
- عمودا الحالة للفحص اليدوي للواجهة ومراجعة المنطق على الترتيب. استخدم معلق، قيد الفحص، مفحوص، أو غير منطبق مع السبب في سجل الأدلة المرتبط.
- يتضمن الكشف عناصر HTML ومعالجات JSX ومكونات الحوارات والقوائم الشائعة. المكونات ذات الأسماء المختلفة والعناصر المنشأة ديناميكياً تتطلب مراجعة المصدر والتشغيل. لا يشمل الجرد اختبارات التنفيذ.
- عند إعادة التوليد احفظ حالات المراجعة والأدلة في تقرير التدقيق المنفصل. الأمر \`node scripts/generate-audit-inventory.mjs\` يعيد إنشاء هذا الجرد بحالاته الأولية.

| الملف | التصديرات | العناصر التفاعلية ومواقعها | واجهة | منطق | ملاحظة |
|---|---|---|---|---|---|
`;
const sql = '\n\n## ترحيلات قاعدة البيانات\n\n| الملف | مراجعة SQL |\n|---|---|\n'
  + migrations.map(file => `| ${link(file)} | معلق |`).join('\n');
fs.writeFileSync(path.join(root, output), header + rows.join('\n') + sql + '\n', 'utf8');
process.stdout.write(`Wrote ${output} with ${files.length} source files and ${migrations.length} migrations.\n`);
