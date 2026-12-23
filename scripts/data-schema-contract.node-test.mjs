import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareDatabaseTypes } from './lib/data-schema-contract.mjs';

const source = `
export interface Database { public: {
  Tables: { items: {
    Row: { id: string; amount: number | null };
    Insert: { id: string; amount?: number | null };
    Update: { id?: string; amount?: number | null };
    Relationships: [];
  } };
  Functions: { save: { Args: { p_id: string; p_amount?: number }; Returns: Json } };
} }`;
const catalog = {
  tables: { items: { columns: [
    { name: 'id', type: 'uuid', nullable: false, default: false },
    { name: 'amount', type: 'numeric', nullable: true, default: false },
  ], relations: [] } },
  functions: [{ name: 'save', args: [
    { name: 'p_id', type: 'uuid', default: false },
    { name: 'p_amount', type: 'numeric', default: true },
  ], result: 'Json' }],
};

test('accepts matching table and RPC contracts', () => {
  assert.deepEqual(compareDatabaseTypes(source, catalog), []);
});
test('rejects column types, nullability and required insert drift', () => {
  const errors = compareDatabaseTypes(source.replace('amount: number | null', 'amount: string')
    .replace('amount?: number | null', 'amount: number | null'), catalog);
  assert.ok(errors.some(error => error.includes('items.Row.amount type')));
  assert.ok(errors.some(error => error.includes('items.Insert.amount optionality')));
});
test('rejects RPC argument, return and access drift', () => {
  assert.ok(compareDatabaseTypes(source.replace('p_amount?: number', 'p_amount: number'), catalog)
    .some(error => error.includes('save incompatible')));
  assert.ok(compareDatabaseTypes(source.replace('Returns: Json', 'Returns: boolean'), catalog)
    .some(error => error.includes('save incompatible')));
  assert.ok(compareDatabaseTypes(source, { ...catalog, functions: [] })
    .some(error => error.includes('not callable by authenticated: save')));
});
test('rejects missing foreign keys and generated write fields', () => {
  const changed = structuredClone(catalog);
  changed.tables.items.relations.push({ name: 'items_id_fkey', columns: ['id'], relation: 'parents', referenced: ['id'] });
  changed.tables.items.columns[1].generated = true;
  const errors = compareDatabaseTypes(source, changed);
  assert.ok(errors.some(error => error.includes('missing relationship items_id_fkey')));
  assert.ok(errors.some(error => error.includes('Insert.amount must be generated')));
});
