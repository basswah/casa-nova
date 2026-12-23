import { readFileSync } from 'node:fs';
import { compareDatabaseTypes } from './lib/data-schema-contract.mjs';
import { readDataCatalog } from './lib/read-data-catalog.mjs';

const catalog = readDataCatalog(process.argv[2]);
const errors = compareDatabaseTypes(readFileSync('src/types/database.ts', 'utf8'), catalog);
console.log(`Compared ${Object.keys(catalog.tables).length} tables and ${catalog.functions.length} authenticated function signatures.`);
if (errors.length) {
  for (const error of errors) console.error(error);
  process.exitCode = 1;
} else console.log('Database contracts match.');
