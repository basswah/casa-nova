import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const migrations = [
  'supabase/migrations/202612150001_reporting_pagination.sql',
  'supabase/migrations/202612150002_admin_partial_update_audit.sql',
].map(read).join('\n');
const tests = ['supabase/tests/role_access.sql', 'supabase/tests/reporting.sql'].map(read).join('\n');
const begin = `BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';
DO $$ BEGIN
  IF to_regclass('public.business_operations') IS NULL
    OR to_regclass('public.consignment_settlement_items') IS NULL
    OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sales_orders' AND column_name='business_date') THEN
    RAISE EXCEPTION 'Apply the preceding POS migrations first';
  END IF;
  IF to_regclass('public.admin_user_update_failures') IS NOT NULL
    OR to_regprocedure('public.get_sales_report(date,date,integer)') IS NOT NULL
    OR to_regprocedure('public.get_sales_orders_page(date,uuid,integer)') IS NOT NULL
    OR to_regprocedure('public.get_available_report_months()') IS NOT NULL THEN
    RAISE EXCEPTION 'Phase three objects already exist; inspect the current schema before applying';
  END IF;
END $$;
`;
const checked = `${begin}\n${migrations}\nSAVEPOINT phase_three_tests;\n${tests}\nROLLBACK TO SAVEPOINT phase_three_tests;\nRELEASE SAVEPOINT phase_three_tests;\n`;
mkdirSync('.security', { recursive: true });
writeFileSync('.security/phase-three-preview.sql', `${checked}ROLLBACK;\nSELECT 'Phase three preview passed and rolled back' AS result;\n`);
writeFileSync('.security/phase-three-apply.sql', `${checked}COMMIT;\nSELECT 'Phase three migrations committed and test fixtures rolled back' AS result;\n`);
console.log('Prepared phase three preview and apply SQL.');
