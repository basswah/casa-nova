import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const walk = directory => fs.readdirSync(directory, { withFileTypes: true })
  .flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? (entry.name === '__tests__' ? [] : walk(file)) : [file];
  });
const slash = file => file.replaceAll('\\', '/');
const files = walk('src').map(slash).filter(file => /\.tsx?$/.test(file) && !/\.(test|spec)\./.test(file));
const fileSet = new Set(files);
const resolveImport = (file, specifier) => {
  const base = specifier.startsWith('@/') ? `src/${specifier.slice(2)}`
    : specifier.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)) : '';
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]
    .find(candidate => fileSet.has(candidate));
};
const migrations = fs.readdirSync('supabase/migrations', { withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith('.sql'))
  .map(entry => `supabase/migrations/${entry.name}`).sort();
const sqlReferences = new Map();
for (const file of migrations) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    const match = line.match(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([\w]+)/i);
    if (match) {
      const refs = sqlReferences.get(match[1]) ?? [];
      refs.push(`${file}#L${index + 1}`);
      sqlReferences.set(match[1], refs);
    }
  });
}
const link = (file, line = 1) => `[${path.posix.basename(file)}](../${file}#L${line})`;
const rows = [];
const dependencies = [];
for (const file of files.sort()) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const entries = [];
  const imports = [];
  const visit = node => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)
      && !node.importClause?.isTypeOnly) {
      const target = resolveImport(file, node.moduleSpecifier.text);
      if (target) imports.push(target);
    }
    if (ts.isCallExpression(node)) {
      const expression = node.expression.getText(source);
      const first = node.arguments[0];
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      if (first && ts.isStringLiteralLike(first) && /\.(rpc|from)$/.test(expression)) {
        const name = first.text;
        const refs = expression.endsWith('.rpc') ? sqlReferences.get(name) : undefined;
        entries.push(`${expression.endsWith('.rpc') ? 'RPC' : 'table'} ${name}@${line}` +
          (refs ? ` (${refs.map(ref => {
            const [sqlFile, anchor] = ref.split('#');
            return link(sqlFile, Number(anchor.slice(1)));
          }).join('، ')})` : ''));
      }
      if (first && /(?:invalidateQueries|setQueryData|useQuery|useMutation)$/.test(expression)) {
        entries.push(`${expression}@${line}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (imports.length) dependencies.push(`| ${link(file)} | ${[...new Set(imports)].map(target => link(target)).join('، ')} |`);
  if (entries.length) rows.push(`| ${link(file)} | ${entries.join('<br>')} |`);
}
const header = `# جرد نقاط الاتصال بالبيانات

جرد ساكن مولّد بالأمر \`node scripts/generate-data-audit.mjs\`. يربط استدعاءات RPC بتعريفات الدوال الظاهرة في الترحيلات حسب ترتيب الملفات. يشمل التعريفات المشروطة وقد توجد تعاريف محمّلة ديناميكياً لا ينفذها الجرد. لا يثبت حالة قاعدة البيانات المنشورة أو مراجعة كل بند. سجل المراجعة والقيود في [تقرير المرحلة الثالثة](data-audit-stage-3.ar.md).

| الملف | مواضع الاستدعاء |
|---|---|
`;
const sqlRows = migrations.map(file => {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const markers = lines.flatMap((line, index) => {
    const match = line.match(/^\s*(CREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|TABLE|TRIGGER|(?:UNIQUE\s+)?INDEX|POLICY)|ALTER\s+POLICY|DROP\s+POLICY|GRANT|REVOKE)\b/i);
    return match ? [`${match[1].toUpperCase()}@[${index + 1}](../${file}#L${index + 1})`] : [];
  });
  return `| ${link(file)} | ${markers.join('<br>') || 'لا توجد أوامر مطابقة للكشف'} |`;
});
const appendix = `\n## اعتماديات ملفات الإنتاج\n\nروابط الاستيراد المباشر وقت التشغيل المكتشفة ساكناً. الاستيراد الديناميكي واعتماديات الأنواع لا تظهر هنا.\n\n| الملف | يعتمد على |\n|---|---|\n`
  + dependencies.join('\n')
  + `\n\n## أوامر الترحيلات\n\nالكشف على بداية السطر، وقد لا يشمل الأوامر الديناميكية أو متعددة الأسطر.\n\n| الترحيل | مواضع الأوامر |\n|---|---|\n`
  + sqlRows.join('\n');
fs.writeFileSync('docs/data-audit-inventory.ar.md', header + rows.join('\n') + '\n' + appendix + '\n');
process.stdout.write(`Wrote ${rows.length} source entries and indexed ${sqlReferences.size} SQL function names.\n`);
