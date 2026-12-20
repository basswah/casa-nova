import { readFileSync } from 'node:fs';

const [localPath, hostedPath] = process.argv.slice(2);
if (!localPath || !hostedPath) {
  console.error('Usage: node scripts/compare-schema-catalogs.mjs <local.json> <hosted.json>');
  process.exit(1);
}
const local = JSON.parse(readFileSync(localPath, 'utf8'));
const hosted = JSON.parse(readFileSync(hostedPath, 'utf8'));
const keyFor = (section, item) => {
  if (section === 'functions') return `${item.name}(${item.args})`;
  if (section === 'columns' || section === 'column_access') return `${item.table}.${item.column}`;
  return item.table ? `${item.table}.${item.name}` : item.name;
};
const canonical = value => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  }
  return value;
};
const equal = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
for (const section of Object.keys(local).sort()) {
  const toMap = rows => new Map(rows.map(row => [keyFor(section, row), row]));
  const a = toMap(local[section]);
  const b = toMap(hosted[section] ?? []);
  const onlyLocal = [...a.keys()].filter(k => !b.has(k));
  const onlyHosted = [...b.keys()].filter(k => !a.has(k));
  const changed = [...a.keys()].filter(k => b.has(k) && !equal(a.get(k), b.get(k)))
    .map(k => ({ key: k, fields: Object.keys(a.get(k)).filter(f => !equal(a.get(k)[f], b.get(k)[f])) }));
  console.log(JSON.stringify({ section, local: a.size, hosted: b.size, onlyLocal, onlyHosted, changed }));
}
