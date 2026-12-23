-- Runs after role_access.sql in the rollback-only regression transaction.
-- A catalog update must never overwrite stock changed by a concurrent sale.
SELECT pg_temp.assert_true(NOT has_column_privilege('authenticated','public.products','quantity','UPDATE'),
  'direct quantity updates must be revoked');
-- Earlier role-access tests exercise account revocation and provisioning.
UPDATE public.profiles SET is_active=true WHERE id=current_setting('test.admin')::uuid;
UPDATE public.profiles SET is_active=false WHERE id=current_setting('test.disabled')::uuid;
SELECT set_config('test.catalog_product',gen_random_uuid()::text,true);
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.must_deny(format('UPDATE public.products SET quantity=42 WHERE id=%L',
  current_setting('test.product')), 'manager cannot directly update stock');
INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity)
VALUES(current_setting('test.catalog_product')::uuid,'Catalog test',10,1000,5,500,10);
SELECT pg_temp.assert_true((public.complete_sale_v2(gen_random_uuid(),jsonb_build_array(jsonb_build_object(
  'product_id',current_setting('test.catalog_product'),'quantity',1,'unit_price_usd',10,
  'unit_price_syp',1000)),'cash')->>'success')::boolean,'sale while catalog form is open');
UPDATE public.products SET name='Renamed catalog test' WHERE id=current_setting('test.catalog_product')::uuid;
SELECT pg_temp.assert_true((SELECT quantity=9 AND name='Renamed catalog test' FROM public.products
  WHERE id=current_setting('test.catalog_product')::uuid),'catalog edit preserves sale quantity');
SELECT set_config('test.catalog_adjust',gen_random_uuid()::text,true);
SELECT pg_temp.assert_true((public.adjust_stock(current_setting('test.catalog_adjust')::uuid,
  current_setting('test.catalog_product')::uuid,2,'cycle count')->>'success')::boolean,'manager adjustment');
SELECT pg_temp.must_deny('SELECT public.receive_stock(gen_random_uuid(),1,5,500)','legacy receipt is blocked');
SELECT pg_temp.assert_true((public.adjust_stock(gen_random_uuid(),current_setting('test.catalog_product')::uuid,1,'test receipt adjustment')
  ->>'success')::boolean,'keyed adjustment remains available');
RESET ROLE;
SELECT pg_temp.assert_true(EXISTS (SELECT 1 FROM public.inventory_movements WHERE
  operation_id=current_setting('test.catalog_adjust')::uuid AND product_id=current_setting('test.catalog_product')::uuid
  AND quantity_delta=2 AND reason='cycle count' AND created_by=current_setting('test.manager')::uuid),
  'adjustment records actor and reason');
SELECT pg_temp.assert_true(EXISTS (SELECT 1 FROM public.inventory_movements WHERE
  product_id=current_setting('test.catalog_product')::uuid AND quantity_delta=1
  AND reason='test receipt adjustment' AND created_by=current_setting('test.manager')::uuid),
  'keyed adjustment records actor and reason');
SELECT pg_temp.login(current_setting('test.admin'),'authenticated');
SET LOCAL ROLE authenticated;
UPDATE public.products SET name='Admin catalog test' WHERE id=current_setting('test.catalog_product')::uuid;
SELECT pg_temp.must_deny(format('UPDATE public.products SET quantity=1 WHERE id=%L',
  current_setting('test.catalog_product')), 'admin cannot directly update stock');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.cashier'),'authenticated');
SET LOCAL ROLE authenticated;
WITH changed AS (UPDATE public.products SET name='Forbidden' WHERE id=current_setting('test.catalog_product')::uuid RETURNING id)
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM changed),'cashier cannot edit catalog');
SELECT pg_temp.must_deny('INSERT INTO public.products(name) VALUES(''Forbidden'')','cashier cannot create product');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.disabled'),'authenticated');
SET LOCAL ROLE authenticated;
WITH changed AS (UPDATE public.products SET name='Forbidden' WHERE id=current_setting('test.catalog_product')::uuid RETURNING id)
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM changed),'disabled account cannot edit catalog');
SELECT pg_temp.must_deny('INSERT INTO public.products(name) VALUES(''Forbidden'')','disabled account cannot create product');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT quantity=12 AND name='Admin catalog test' FROM public.products
  WHERE id=current_setting('test.catalog_product')::uuid),'unauthorized writes leave catalog and stock intact');
