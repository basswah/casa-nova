-- Operation status must be scoped to both the actor and the operation type.
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.status_stock_id',gen_random_uuid()::text,true);
SELECT pg_temp.assert_true((public.adjust_stock(current_setting('test.status_stock_id')::uuid,
  current_setting('test.product')::uuid,1,'Status test')->>'success')::boolean,'stock operation succeeds');
SELECT pg_temp.assert_true((public.get_operation_status(current_setting('test.status_stock_id')::uuid,
  'stock_adjustment')->>'found')::boolean,'stock status is available');
SELECT pg_temp.assert_true(NOT (public.get_operation_status(current_setting('test.status_stock_id')::uuid,
  'sale')->>'found')::boolean,'stock status cannot be read as a sale');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.admin'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(NOT (public.get_operation_status(current_setting('test.status_stock_id')::uuid,
  'stock_adjustment')->>'found')::boolean,'another actor cannot read stock status');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.cashier'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.must_deny(format('SELECT public.get_operation_status(%L,''stock_adjustment'')',
  current_setting('test.status_stock_id')),'cashier cannot read stock status');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.disabled'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.must_deny(format('SELECT public.get_operation_status(%L,''stock_adjustment'')',
  current_setting('test.status_stock_id')),'disabled actor cannot read status');
RESET ROLE;
