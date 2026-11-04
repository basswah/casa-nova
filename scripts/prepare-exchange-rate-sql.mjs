import { mkdirSync,readFileSync,writeFileSync } from 'node:fs';
const migration=readFileSync('supabase/migrations/202611040002_atomic_exchange_rate.sql','utf8');
const tests=readFileSync('supabase/tests/exchange_rate.sql','utf8');
const begin="BEGIN;\nSET LOCAL lock_timeout='5s';\nSET LOCAL statement_timeout='45s';\n";
mkdirSync('.security',{recursive:true});
writeFileSync('.security/exchange-rate-preview.sql',`${begin}${migration}\n${tests}\nROLLBACK;\nSELECT 'Exchange rate tests passed; migration, prices and fixtures rolled back' AS result;\n`);
writeFileSync('.security/exchange-rate-apply.sql',`${begin}${migration}\nSAVEPOINT exchange_tests;\n${tests}\nROLLBACK TO SAVEPOINT exchange_tests;\nRELEASE SAVEPOINT exchange_tests;\nCOMMIT;\nSELECT 'Atomic exchange rate update committed; test fixtures rolled back' AS result;\n`);
console.log('Prepared exchange-rate migration preview and apply SQL. Nothing has been deployed.');
