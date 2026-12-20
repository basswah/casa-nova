import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

// Compare function bodies captured from PostgreSQL with migration source.
// This is a source comparison, not a replacement for replaying migrations.
const baselinePath = process.argv[2];
if (!baselinePath) {
  console.error('Usage: node scripts/compare-schema-baseline.mjs <baseline.json>');
  process.exit(1);
}

const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
const definitions = new Map();
const functionPattern = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([\w]+)\s*\([\s\S]*?\bAS\s+(\$[\w]*\$)([\s\S]*?)\2/gi;

for (const file of readdirSync('supabase/migrations').filter(name => name.endsWith('.sql')).sort()) {
  const sql = readFileSync(`supabase/migrations/${file}`, 'utf8').replace(/\r\n/g, '\n');
  for (const match of sql.matchAll(functionPattern)) {
    const hash = createHash('md5').update(match[3]).digest('hex');
    const entries = definitions.get(match[1]) ?? [];
    entries.push({ file, hash });
    definitions.set(match[1], entries);
  }
}

for (const fn of baseline.functions) {
  const candidates = definitions.get(fn.name) ?? [];
  const matches = candidates.filter(candidate => candidate.hash === fn.normalized_body_hash);
  const source = matches.at(-1)?.file ?? 'no matching local body';
  console.log(`${fn.name}(${fn.args}) — ${source}`);
}
