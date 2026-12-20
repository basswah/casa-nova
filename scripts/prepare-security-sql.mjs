import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const migrations = [
  '202610180001_harden_create_return.sql',
  '202610180002_role_based_access.sql',
  '202611040001_security_hardening.sql',
  '202612150001_reporting_pagination.sql',
  '202612150002_admin_partial_update_audit.sql',
].map(name => readFileSync(`supabase/migrations/${name}`, 'utf8')).join('\n');
const tests = [
  'supabase/tests/role_access.sql',
  'supabase/tests/reporting.sql',
  'supabase/tests/purchase_retries.sql',
  'supabase/tests/purchase_status.sql',
  'supabase/tests/product_catalog_permissions.sql',
  'supabase/tests/consignment_history.sql',
  'supabase/tests/pending_operation_status.sql',
  'supabase/tests/profile_policy.sql',
  'supabase/tests/legacy_sale_wrapper.sql',
].map(path => readFileSync(path, 'utf8')).join('\n');
const begin = "BEGIN;\nSET LOCAL lock_timeout = '5s';\nSET LOCAL statement_timeout = '45s';\n";
mkdirSync('.security', { recursive: true });
writeFileSync('.security/preview.sql', `${begin}${migrations}\n${tests}\nROLLBACK;\nSELECT 'Security preview passed; all changes rolled back' AS result;\n`);
writeFileSync('.security/apply.sql', `${begin}${migrations}\nSAVEPOINT security_regression;\n${tests}\nROLLBACK TO SAVEPOINT security_regression;\nRELEASE SAVEPOINT security_regression;\nCOMMIT;\nSELECT 'Security migrations committed; test data rolled back' AS result;\n`);
writeFileSync('.security/verify.sql', `${begin}${tests}\nROLLBACK;\nSELECT 'Security regression tests passed; all test data rolled back' AS result;\n`);
console.log('Prepared transactional security preview, deployment, and verification SQL.');
