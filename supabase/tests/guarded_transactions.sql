-- Runs in the rollback-only suite after role_access.sql.
SELECT set_config('test.guard_product',gen_random_uuid()::text,true),
       set_config('test.guard_rate',(SELECT value FROM public.settings WHERE key='exchange_rate'),true),
       set_config('test.guard_op',gen_random_uuid()::text,true),
       set_config('test.guard_settings_op',gen_random_uuid()::text,true);
INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity)
VALUES(current_setting('test.guard_product')::uuid,'Guarded sale test',10,
  round(10*current_setting('test.guard_rate')::numeric),4,40,20);
SELECT pg_temp.login(current_setting('test.cashier'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.guard_items',jsonb_build_array(jsonb_build_object(
  'product_id',current_setting('test.guard_product'),'quantity',2,'unit_price_usd',10,
  'unit_price_syp',round(10*current_setting('test.guard_rate')::numeric)))::text,true);
SELECT set_config('test.guard_sale',public.complete_sale_v3(current_setting('test.guard_op')::uuid,
  current_setting('test.guard_items')::jsonb,25,'cash')::text,true);
SELECT pg_temp.assert_true((current_setting('test.guard_sale')::jsonb->>'success')::boolean,'cashier discount allowed');
SELECT pg_temp.assert_true((SELECT total_usd=15 FROM public.sales_orders
  WHERE id=(current_setting('test.guard_sale')::jsonb->>'order_id')::uuid),'discount total');
SELECT pg_temp.assert_true(NOT (public.complete_sale_v3(gen_random_uuid(),
  jsonb_set(current_setting('test.guard_items')::jsonb,'{0,unit_price_usd}','1'),0,'cash')->>'success')::boolean,
  'cashier cannot override price');
SELECT pg_temp.assert_true(NOT (public.complete_sale_v3(gen_random_uuid(),current_setting('test.guard_items')::jsonb,
  100,'cash')->>'success')::boolean,'zero sale rejected');
SELECT pg_temp.assert_true(NOT (public.save_settings_v2(gen_random_uuid(),'{"exchange_rate":"2"}',
  jsonb_build_object('exchange_rate',current_setting('test.guard_rate')))->>'success')::boolean,'cashier rate denied');
RESET ROLE;


SELECT set_config('test.account_op',gen_random_uuid()::text,true),
       set_config('test.account_user',gen_random_uuid()::text,true);
INSERT INTO public.admin_account_creations(operation_id,actor_id,email,display_name,role)
VALUES(current_setting('test.account_op')::uuid,current_setting('test.admin')::uuid,'journal-test@example.invalid','Journal test','manager');
INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data,aud,role)
VALUES(current_setting('test.account_user')::uuid,'journal-test@example.invalid','{}',
  jsonb_build_object('admin_creation_operation_id',current_setting('test.account_op')),'authenticated','authenticated');
SELECT pg_temp.login('','service_role');
SET LOCAL ROLE service_role;
SELECT pg_temp.assert_true((public.finalize_admin_created_account(current_setting('test.account_op')::uuid,
  current_setting('test.admin')::uuid)->>'status')='complete','account journal finalizes');
SELECT pg_temp.assert_true((public.finalize_admin_created_account(current_setting('test.account_op')::uuid,
  current_setting('test.admin')::uuid)->>'id')=current_setting('test.account_user'),'account journal replays');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT role='manager' AND is_active FROM public.profiles
  WHERE id=current_setting('test.account_user')::uuid),'account profile provisioned');
SELECT pg_temp.assert_true(NOT has_table_privilege('authenticated','public.admin_account_creations','SELECT'),
  'account journal is private');
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((public.save_settings_v2(current_setting('test.guard_settings_op')::uuid,
  '{"exchange_rate":"12345"}',jsonb_build_object('exchange_rate',current_setting('test.guard_rate')))->>'success')::boolean,
  'manager saves rate');
SELECT pg_temp.assert_true((public.save_settings_v2(current_setting('test.guard_settings_op')::uuid,
  '{"exchange_rate":"12345"}',jsonb_build_object('exchange_rate',current_setting('test.guard_rate')))->>'success')::boolean,
  'settings replay succeeds');
SELECT pg_temp.assert_true(NOT (public.save_settings_v2(gen_random_uuid(),'{"exchange_rate":"12346"}',
  jsonb_build_object('exchange_rate',current_setting('test.guard_rate')))->>'success')::boolean,'stale settings rejected');
SELECT pg_temp.assert_true((public.complete_sale_v3(current_setting('test.guard_op')::uuid,
  current_setting('test.guard_items')::jsonb,25,'cash')->>'success')::boolean=false,'cross actor replay denied');
RESET ROLE;

SELECT pg_temp.login(current_setting('test.cashier'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(public.complete_sale_v3(current_setting('test.guard_op')::uuid,
  current_setting('test.guard_items')::jsonb,25,'cash')=current_setting('test.guard_sale')::jsonb,
  'sale replay survives a later rate change');
RESET ROLE;
