import { writeFileSync } from 'node:fs';
import { sqlType } from './lib/data-schema-contract.mjs';
import { readDataCatalog } from './lib/read-data-catalog.mjs';

const catalog = readDataCatalog(process.argv[2]);
if (catalog.unsupported.length) throw new Error(`Unsupported public objects: ${catalog.unsupported.join(', ')}`);
const quote = value => JSON.stringify(value);
const type = value => {
  const mapped = sqlType(value);
  if (mapped.includes('UNSUPPORTED')) throw new Error(`Unsupported SQL type: ${value}`);
  return mapped;
};
// These RPCs use null cursors for the first page. PostgreSQL does not
// encode argument nullability in pg_proc.
const nullableArgs = new Set(['p_cursor_created_at', 'p_cursor_date', 'p_cursor_id', 'p_product_ids']);
const lines = [
  '/* Generated from the isolated migration schema. See supabase/SECURITY.md. */',
  'export type Json = string | number | boolean | null | { [key: string]: Json } | Json[];',
  '', 'export interface Database {', '  public: {', '    Tables: {',
];
for (const [name, table] of Object.entries(catalog.tables)) {
  lines.push(`      ${name}: {`);
  for (const mode of ['Row', 'Insert', 'Update']) {
    lines.push(`        ${mode}: {`);
    for (const column of table.columns) {
      const generated = column.generated && mode !== 'Row';
      const optional = generated || mode === 'Update' || (mode === 'Insert' && (column.nullable || column.default));
      const base = type(column.type);
      const nullable = column.nullable && base !== 'Json';
      lines.push(`          ${column.name}${optional ? '?' : ''}: ${generated ? 'never' : base + (nullable ? ' | null' : '')};`);
    }
    lines.push('        };');
  }
  lines.push('        Relationships: [');
  for (const relation of table.relations) {
    lines.push(`          { foreignKeyName: ${quote(relation.name)}; columns: [${relation.columns.map(quote).join(', ')}]; referencedRelation: ${quote(relation.relation)}; referencedColumns: [${relation.referenced.map(quote).join(', ')}] },`);
  }
  lines.push('        ];', '      };');
}
lines.push('    };', '    Views: Record<string, never>;', '    Functions: {');
const functions = new Map();
for (const fn of catalog.functions) functions.set(fn.name, [...(functions.get(fn.name) ?? []), fn]);
for (const [name, signatures] of functions) {
  if (new Set(signatures.map(fn => fn.result)).size !== 1) throw new Error(`Inconsistent overload results for ${name}`);
  const args = signatures.map(fn => fn.args.length
    ? `{ ${fn.args.map(arg => `${arg.name}${arg.default ? '?' : ''}: ${type(arg.type)}${nullableArgs.has(arg.name) ? ' | null' : ''}`).join('; ')} }`
    : 'Record<PropertyKey, never>');
  lines.push(`      ${name}: { Args: ${args.join(' | ')}; Returns: ${signatures[0].result}; };`);
}
lines.push('    };', '    Enums: Record<string, never>;', '    CompositeTypes: Record<string, never>;', '  };', '}', '');
const output = lines.join('\n');
if (process.argv[3] === '--write') writeFileSync('src/types/database.ts', output);
else process.stdout.write(output);
