-- Run after the role-access fixtures; all reads use the active manager profile.
-- The role-access suite disables its admin at the end to test revocation.
UPDATE public.profiles SET is_active=true WHERE id=current_setting('test.admin')::uuid;
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(jsonb_typeof(public.get_available_report_months())='array',
  'available report months returns a JSON array');

SELECT pg_temp.assert_true(
  (public.get_sales_report(current_date,current_date,10)->'sales_summary'->>'transaction_count')::integer = (
    SELECT count(*)::integer FROM public.sales_orders
    WHERE status='completed' AND business_date BETWEEN current_date AND current_date
  ), 'report transaction count matches completed orders');
SELECT pg_temp.assert_true(
  jsonb_typeof(public.get_sales_report(current_date,current_date,10)->'top_products')='array',
  'report top products is an array');

SELECT set_config('test.report_page_one',public.get_sales_orders_page(NULL,NULL,2)::text,true);
SELECT pg_temp.assert_true(jsonb_array_length(current_setting('test.report_page_one')::jsonb->'items') <= 2,
  'sales page respects requested size');
SELECT pg_temp.assert_true(
  NOT (current_setting('test.report_page_one')::jsonb->>'has_more')::boolean
  OR (current_setting('test.report_page_one')::jsonb->'next_cursor' ?& ARRAY['date','id']),
  'sales page provides a complete cursor when more rows exist');
SELECT set_config('test.report_page_two',CASE
  WHEN (current_setting('test.report_page_one')::jsonb->>'has_more')::boolean THEN
    public.get_sales_orders_page(
      (current_setting('test.report_page_one')::jsonb->'next_cursor'->>'date')::date,
      (current_setting('test.report_page_one')::jsonb->'next_cursor'->>'id')::uuid,2)::text
  ELSE '{"items":[]}' END,true);
SELECT pg_temp.assert_true(NOT EXISTS (
  SELECT 1 FROM jsonb_array_elements(current_setting('test.report_page_one')::jsonb->'items') AS first_page(item),
    jsonb_array_elements(current_setting('test.report_page_two')::jsonb->'items') AS second_page(item)
  WHERE first_page.item->>'id'=second_page.item->>'id'
), 'adjacent sales pages do not repeat IDs');

RESET ROLE;
SELECT pg_temp.login('', 'service_role');
SET LOCAL ROLE service_role;
INSERT INTO public.admin_user_update_failures(actor_id,target_id,auth_fields,profile_fields,failed_stage,failure_code)
VALUES(current_setting('test.admin')::uuid,current_setting('test.cashier')::uuid,
  ARRAY['password'],ARRAY['role'],'profile_update','42501');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.admin_user_update_failures),
  'manager cannot read account-update audit');
SELECT pg_temp.must_deny(format(
  'INSERT INTO public.admin_user_update_failures(actor_id,target_id,auth_fields,profile_fields,failed_stage,failure_code) VALUES (%L,%L,ARRAY[''email''],ARRAY[''role''],''profile_update'',''42501'')',
  current_setting('test.admin'),current_setting('test.cashier')),
  'authenticated manager cannot forge account-update audit');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.admin'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM public.admin_user_update_failures
  WHERE actor_id=current_setting('test.admin')::uuid),'admin can review account-update audit');

SELECT pg_temp.login(gen_random_uuid()::text,'authenticated');
SELECT pg_temp.must_deny('SELECT public.get_sales_report(current_date,current_date,10)',
  'report RPC rejects users without an active app role');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.cashier'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.must_deny('SELECT public.get_sales_report(current_date,current_date,10)',
  'cashier cannot read report costs or profit');
SELECT pg_temp.must_deny('SELECT public.get_available_report_months()',
  'cashier cannot access report month presets');
RESET ROLE;
