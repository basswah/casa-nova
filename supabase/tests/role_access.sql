-- Transactional integration tests. The runner always rolls these fixtures back.
INSERT INTO public.settings(key,value) VALUES('exchange_rate','10000')
  ON CONFLICT(key) DO UPDATE SET value=excluded.value;
CREATE FUNCTION pg_temp.assert_true(value boolean, message text) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN
  IF value IS DISTINCT FROM true THEN RAISE EXCEPTION 'Security test failed: %', message; END IF;
END $$;
CREATE FUNCTION pg_temp.must_deny(statement text, message text) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN
  BEGIN EXECUTE statement;
  EXCEPTION
    WHEN insufficient_privilege THEN RETURN;
    WHEN raise_exception THEN
      IF SQLERRM = 'Forbidden' THEN RETURN; ELSE RAISE; END IF;
  END;
  RAISE EXCEPTION 'Security test failed (operation allowed): %', message;
END $$;
CREATE FUNCTION pg_temp.login(user_id text, role_name text) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN
  PERFORM set_config('request.jwt.claim.sub',user_id,true);
  PERFORM set_config('request.jwt.claim.role',role_name,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',user_id,'role',role_name)::text,true);
END $$;
DO $$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO anon, authenticated, service_role',
    (SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.assert_true(boolean,text),
  pg_temp.must_deny(text,text), pg_temp.login(text,text) TO anon, authenticated, service_role;
SELECT set_config('test.admin',gen_random_uuid()::text,true),
  set_config('test.manager',gen_random_uuid()::text,true),
  set_config('test.cashier',gen_random_uuid()::text,true),
  set_config('test.disabled',gen_random_uuid()::text,true),
  set_config('test.product',gen_random_uuid()::text,true),
  set_config('test.supplier',gen_random_uuid()::text,true),
  set_config('test.order',gen_random_uuid()::text,true);

INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data,aud,role)
SELECT current_setting('test.'||x)::uuid,
  current_setting('test.'||x)||'@security-test.invalid',
  '{"role":"admin","is_active":true,"display_name":"Security test"}'::jsonb,
  '{}'::jsonb,'authenticated','authenticated'
FROM unnest(ARRAY['admin','manager','cashier','disabled']) x;
SELECT pg_temp.assert_true((SELECT count(*) = 4 FROM public.profiles
  WHERE id IN (current_setting('test.admin')::uuid,current_setting('test.manager')::uuid,
    current_setting('test.cashier')::uuid,current_setting('test.disabled')::uuid)
  AND role = 'cashier' AND NOT is_active),'signup metadata must not grant access');
UPDATE public.profiles SET role = 'admin',is_active=true WHERE id = current_setting('test.admin')::uuid;
UPDATE public.profiles SET role = 'manager',is_active=true WHERE id = current_setting('test.manager')::uuid;
UPDATE public.profiles SET is_active=true WHERE id = current_setting('test.cashier')::uuid;
INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity)
VALUES(current_setting('test.product')::uuid,'Security test',10,100000,4,40000,100);
INSERT INTO public.sales_orders(id,total_usd,total_syp,status,created_by)
VALUES(current_setting('test.order')::uuid,10,100000,'completed',current_setting('test.manager')::uuid);
INSERT INTO public.suppliers(id,name) VALUES(current_setting('test.supplier')::uuid,'Security test');
INSERT INTO public.settings(key,value) VALUES('__security_test_'||current_setting('test.product'),'before');

SELECT pg_temp.login('', 'anon');
SET LOCAL ROLE anon;
SELECT pg_temp.must_deny('SELECT id FROM public.products','anonymous catalog access');
SELECT pg_temp.must_deny('SELECT * FROM public.settings','anonymous settings access');
SELECT pg_temp.must_deny('SELECT * FROM public.suppliers','anonymous supplier access');
SELECT pg_temp.must_deny('SELECT public.has_app_role(ARRAY[''admin''])','anonymous role RPC');
SELECT pg_temp.assert_true(NOT has_function_privilege('anon','public.complete_sale(numeric,numeric,jsonb,text)','EXECUTE'),'anonymous cannot call checkout');
SELECT pg_temp.assert_true(NOT has_function_privilege('anon','public.create_return(uuid,text,jsonb)','EXECUTE'),'anonymous cannot call returns');
RESET ROLE;

SELECT pg_temp.login(current_setting('test.cashier'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(public.has_app_role(ARRAY['cashier']), 'cashier role recognized');
SELECT pg_temp.assert_true(NOT public.is_admin(), 'cashier not admin');
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM public.profiles),'cashier reads own profile only');
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM public.sales_orders WHERE id=current_setting('test.order')::uuid),'cashier reads another staff member invoice');
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.suppliers),'cashier cannot read suppliers');
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.purchase_orders),'cashier cannot read purchasing');
SELECT pg_temp.must_deny('SELECT cost_usd FROM public.products','cashier cost column');
SELECT pg_temp.must_deny('SELECT * FROM public.manager_product_data(NULL)','cashier product detail RPC');
SELECT pg_temp.must_deny('UPDATE public.profiles SET role=''admin'' WHERE id=auth.uid()','self promotion');
SELECT pg_temp.must_deny('INSERT INTO public.products(name) VALUES(''bad'')','cashier creates product');
SELECT pg_temp.must_deny(format('UPDATE public.products SET quantity=0 WHERE id=%L',
  current_setting('test.product')),'cashier direct stock update denied');
SELECT pg_temp.assert_true((SELECT quantity=100 FROM public.products WHERE id=current_setting('test.product')::uuid),'cashier stock write blocked');
SELECT set_config('test.checkout', public.complete_sale_v2(gen_random_uuid(),jsonb_build_array(jsonb_build_object(
  'product_id',current_setting('test.product'),'quantity',2,'unit_price_usd',10,'unit_price_syp',100000)),'cash')::text,true);
SELECT pg_temp.assert_true((current_setting('test.checkout')::jsonb->>'success')::boolean,'cashier checkout RPC');
SELECT pg_temp.assert_true((SELECT total_usd=20 AND total_syp=200000 FROM public.sales_orders
  WHERE id=(current_setting('test.checkout')::jsonb->>'order_id')::uuid),'header totals cannot be forged');
SELECT pg_temp.assert_true((SELECT quantity=98 FROM public.products WHERE id=current_setting('test.product')::uuid),'checkout deducts stock');
SELECT pg_temp.assert_true(NOT (public.complete_sale_v2(gen_random_uuid(),'[]','cash')->>'success')::boolean,'empty checkout rejected');
SELECT pg_temp.must_deny('SELECT public.receive_stock(gen_random_uuid(),1,1,1)','legacy stock receipt blocked');
SELECT pg_temp.must_deny('SELECT public.bulk_update_syp_prices(10000)','cashier bulk pricing rejected');
SELECT pg_temp.must_deny('SELECT public.admin_update_profile(auth.uid(),auth.uid(),NULL,''admin'',true)','cashier admin RPC rejected');
SELECT set_config('test.return',jsonb_build_array((SELECT jsonb_build_object(
  'item_id',id,'product_id',product_id,'quantity',1) FROM public.sales_order_items
  WHERE so_id=(current_setting('test.checkout')::jsonb->>'order_id')::uuid))::text,true);
SELECT pg_temp.assert_true((public.create_return_v2(gen_random_uuid(),(current_setting('test.checkout')::jsonb->>'order_id')::uuid,'Test',current_setting('test.return')::jsonb)->>'success')::boolean,'cashier return RPC');
SELECT pg_temp.assert_true((SELECT quantity=99 FROM public.products WHERE id=current_setting('test.product')::uuid),'return restores stock');
SELECT pg_temp.assert_true((public.create_return_v2(gen_random_uuid(),(current_setting('test.checkout')::jsonb->>'order_id')::uuid,'Test',current_setting('test.return')::jsonb)->>'success')::boolean,'return remaining unit');
SELECT pg_temp.assert_true(NOT (public.create_return_v2(gen_random_uuid(),(current_setting('test.checkout')::jsonb->>'order_id')::uuid,'Test',current_setting('test.return')::jsonb)->>'success')::boolean,'repeated return cannot refund twice');
RESET ROLE;

SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT (x->>'cost_usd')::numeric=4 FROM public.manager_product_data(ARRAY[current_setting('test.product')::uuid]) x),'manager reads costs via guarded RPC');
SELECT pg_temp.must_deny(format('UPDATE public.products SET quantity=101 WHERE id=%L',
  current_setting('test.product')),'manager direct stock update denied');
SELECT pg_temp.assert_true((public.adjust_stock(gen_random_uuid(),current_setting('test.product')::uuid,1,'Security test adjustment')
  ->>'success')::boolean,'manager audited stock adjustment allowed');
SELECT pg_temp.assert_true((SELECT quantity=101 FROM public.products WHERE id=current_setting('test.product')::uuid),'manager stock adjustment applied');
SELECT pg_temp.must_deny('UPDATE public.profiles SET role=''admin'' WHERE id=auth.uid()','manager cannot promote');
SELECT pg_temp.must_deny('INSERT INTO public.settings(key,value) VALUES(''__forbidden_test'',''bad'')','manager settings insert rejected');
SELECT pg_temp.must_deny('UPDATE public.settings SET value=''bad'' WHERE key=''__security_test_''||current_setting(''test.product'')','manager direct settings update denied');
SELECT pg_temp.assert_true((SELECT value='before' FROM public.settings WHERE key='__security_test_'||current_setting('test.product')),'manager settings update rejected');
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM public.suppliers WHERE id=current_setting('test.supplier')::uuid),'manager supplier read allowed');
SELECT set_config('test.purchase_failure',public.create_purchase_invoice_v2(gen_random_uuid(),
  jsonb_build_object('supplier_id',current_setting('test.supplier'),'order_date',CURRENT_DATE,'created_by',current_setting('test.manager')),
  jsonb_build_array(
    jsonb_build_object('product_id',current_setting('test.product'),'product_name','Security test','quantity',2,'unit_price_usd',5,'unit_price_syp',500),
    jsonb_build_object('product_id',current_setting('test.product'),'product_name','Security test','quantity',0,'unit_price_usd',5,'unit_price_syp',500)
  ))::text,true);
SELECT pg_temp.assert_true(NOT (current_setting('test.purchase_failure')::jsonb->>'success')::boolean,'invalid later invoice line is rejected');
SELECT pg_temp.assert_true((SELECT quantity=101 FROM public.products WHERE id=current_setting('test.product')::uuid),'failed invoice rolls back earlier stock receipts');
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.purchase_orders WHERE created_by=current_setting('test.manager')::uuid),'failed invoice rolls back order header');
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.purchase_order_items i JOIN public.purchase_orders o ON o.id=i.po_id WHERE o.created_by=current_setting('test.manager')::uuid),'failed invoice rolls back invoice lines');
SELECT set_config('test.purchase_success',public.create_purchase_invoice_v2(gen_random_uuid(),
  jsonb_build_object('supplier_id',current_setting('test.supplier'),'order_date',CURRENT_DATE,'created_by',current_setting('test.manager')),
  jsonb_build_array(jsonb_build_object('product_id',current_setting('test.product'),'product_name','Security test','quantity',2,'unit_price_usd',5,'unit_price_syp',500)))::text,true);
SELECT pg_temp.assert_true((current_setting('test.purchase_success')::jsonb->>'success')::boolean,'purchase invoice succeeds');
SELECT pg_temp.assert_true((SELECT quantity=103 FROM public.products WHERE id=current_setting('test.product')::uuid),'purchase invoice receives stock');
SELECT set_config('test.purchase_return',public.create_linked_purchase_return(gen_random_uuid(),jsonb_build_object(
  'product_id',current_setting('test.product'),'po_id',(current_setting('test.purchase_success')::jsonb->>'order_id'),
  'purchase_order_item_id',(SELECT id FROM public.purchase_order_items WHERE po_id=(current_setting('test.purchase_success')::jsonb->>'order_id')::uuid LIMIT 1),
  'quantity',1,'unit_price_usd',5,'unit_price_syp',500,'reason','test'))::text,true);
SELECT pg_temp.assert_true((current_setting('test.purchase_return')::jsonb->>'success')::boolean,'purchase return succeeds');
SELECT pg_temp.assert_true((SELECT quantity=102 FROM public.products WHERE id=current_setting('test.product')::uuid),'purchase return deducts stock');
SELECT pg_temp.assert_true((public.void_purchase_return(gen_random_uuid(),(current_setting('test.purchase_return')::jsonb->'purchase_return'->>'id')::uuid)->>'success')::boolean,'purchase return void succeeds');
SELECT pg_temp.assert_true((SELECT quantity=103 FROM public.products WHERE id=current_setting('test.product')::uuid),'deleting purchase return restores stock');
SELECT set_config('test.expected_sale_cost',(
  SELECT x->>'cost_usd' FROM public.manager_product_data(ARRAY[current_setting('test.product')::uuid]) x),true);
SELECT set_config('test.sale_operation',gen_random_uuid()::text,true);
SELECT set_config('test.sale_v2_result',public.complete_sale_v2(
  current_setting('test.sale_operation')::uuid,
  jsonb_build_array(jsonb_build_object('product_id',current_setting('test.product'),'quantity',1,'unit_price_usd',10,'unit_price_syp',100000)),
  'cash')::text,true);
SELECT pg_temp.assert_true((current_setting('test.sale_v2_result')::jsonb->>'success')::boolean,'idempotent sale succeeds');
SELECT pg_temp.assert_true((public.complete_sale_v2(
  current_setting('test.sale_operation')::uuid,
  jsonb_build_array(jsonb_build_object('product_id',current_setting('test.product'),'quantity',1,'unit_price_usd',10,'unit_price_syp',100000)),
  'cash')->>'order_id')=current_setting('test.sale_v2_result')::jsonb->>'order_id','same sale operation returns same order');
SELECT pg_temp.assert_true((SELECT quantity=102 FROM public.products WHERE id=current_setting('test.product')::uuid),'sale retry deducts stock once');
SELECT pg_temp.assert_true((SELECT product_name_snapshot='Security test'
  AND unit_cost_usd_snapshot=current_setting('test.expected_sale_cost')::numeric
  AND snapshot_source='sale_transaction' FROM public.get_consignment_sale_items_page(NULL,NULL,500)
  WHERE so_id=(current_setting('test.sale_v2_result')::jsonb->>'order_id')::uuid),'sale line captures immutable name and cost');
UPDATE public.products SET name='Renamed after sale',cost_usd=99 WHERE id=current_setting('test.product')::uuid;
SELECT pg_temp.assert_true((SELECT product_name_snapshot='Security test'
  AND unit_cost_usd_snapshot=current_setting('test.expected_sale_cost')::numeric
  FROM public.get_consignment_sale_items_page(NULL,NULL,500) WHERE so_id=(current_setting('test.sale_v2_result')::jsonb->>'order_id')::uuid),'catalog changes do not rewrite sale snapshot');
UPDATE public.products SET name='Security test',cost_usd=4 WHERE id=current_setting('test.product')::uuid;
SELECT pg_temp.assert_true(NOT (public.complete_sale_v2(
  current_setting('test.sale_operation')::uuid,
  jsonb_build_array(jsonb_build_object('product_id',current_setting('test.product'),'quantity',2,'unit_price_usd',10,'unit_price_syp',100000)),
  'cash')->>'success')::boolean,'sale operation ID rejects a different payload');
SELECT set_config('test.return_operation',gen_random_uuid()::text,true);
SELECT set_config('test.return_v2_items',jsonb_build_array((SELECT jsonb_build_object(
  'item_id',id,'product_id',product_id,'quantity',1) FROM public.sales_order_items
  WHERE so_id=(current_setting('test.sale_v2_result')::jsonb->>'order_id')::uuid))::text,true);
SELECT pg_temp.assert_true((public.create_return_v2(current_setting('test.return_operation')::uuid,
  (current_setting('test.sale_v2_result')::jsonb->>'order_id')::uuid,'test',current_setting('test.return_v2_items')::jsonb)->>'success')::boolean,'idempotent customer return succeeds');
SELECT pg_temp.assert_true((public.create_return_v2(current_setting('test.return_operation')::uuid,
  (current_setting('test.sale_v2_result')::jsonb->>'order_id')::uuid,'test',current_setting('test.return_v2_items')::jsonb)->>'success')::boolean,'same return operation returns prior success');
SELECT pg_temp.assert_true((SELECT quantity=103 FROM public.products WHERE id=current_setting('test.product')::uuid),'customer return retry restores stock once');
SELECT pg_temp.assert_true((public.get_operation_status(current_setting('test.sale_operation')::uuid)->>'found')::boolean,'operation status is available to its actor');
UPDATE public.products SET archived_at=now() WHERE id=current_setting('test.product')::uuid;
SELECT pg_temp.assert_true(NOT (public.complete_sale_v2(gen_random_uuid(),jsonb_build_array(
  jsonb_build_object('product_id',current_setting('test.product'),'quantity',1,'unit_price_usd',10,'unit_price_syp',100000)),
  'cash')->>'success')::boolean,'archived product cannot be sold');
UPDATE public.products SET archived_at=NULL WHERE id=current_setting('test.product')::uuid;

SELECT set_config('test.consignment_product',gen_random_uuid()::text,true);
INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity,is_consignment,supplier_id)
VALUES(current_setting('test.consignment_product')::uuid,'Consignment snapshot test',10,1000,7,700,2,true,current_setting('test.supplier')::uuid);
SELECT set_config('test.consignment_sale_operation',gen_random_uuid()::text,true);
SELECT set_config('test.consignment_sale',public.complete_sale_v2(current_setting('test.consignment_sale_operation')::uuid,
  jsonb_build_array(jsonb_build_object('product_id',current_setting('test.consignment_product'),'quantity',1,'unit_price_usd',10,'unit_price_syp',1000)),
  'cash')::text,true);
SELECT pg_temp.assert_true((current_setting('test.consignment_sale')::jsonb->>'success')::boolean,'consignment sale captures');
SELECT set_config('test.consignment_line',(
  SELECT id::text FROM public.sales_order_items WHERE so_id=(current_setting('test.consignment_sale')::jsonb->>'order_id')::uuid),true);
SELECT set_config('test.settlement_operation',gen_random_uuid()::text,true);
SELECT set_config('test.first_settlement',public.create_consignment_settlement(
  current_setting('test.settlement_operation')::uuid,current_setting('test.supplier')::uuid,
  ARRAY[current_setting('test.consignment_line')::uuid])::text,true);
SELECT pg_temp.assert_true((current_setting('test.first_settlement')::jsonb->>'success')::boolean,'consignment settlement succeeds');
SELECT pg_temp.assert_true((SELECT is_settled FROM public.sales_order_items WHERE id=current_setting('test.consignment_line')::uuid),'settlement marks the sale line');
SELECT set_config('test.consignment_return_operation',gen_random_uuid()::text,true);
SELECT pg_temp.assert_true((public.create_return_v2(current_setting('test.consignment_return_operation')::uuid,
  (current_setting('test.consignment_sale')::jsonb->>'order_id')::uuid,'returned after settlement',
  jsonb_build_array(jsonb_build_object('item_id',current_setting('test.consignment_line'),
    'product_id',current_setting('test.consignment_product'),'quantity',1)))->>'success')::boolean,'consignment return after settlement succeeds');
SELECT pg_temp.assert_true((SELECT amount_usd=-7 AND settlement_id IS NULL
  FROM public.consignment_settlement_adjustments WHERE return_id=(SELECT id FROM public.returns
    WHERE so_id=(current_setting('test.consignment_sale')::jsonb->>'order_id')::uuid)),'settled return records a pending supplier credit');
SELECT set_config('test.adjustment_settlement_operation',gen_random_uuid()::text,true);
SELECT set_config('test.adjustment_settlement',public.create_consignment_settlement(
  current_setting('test.adjustment_settlement_operation')::uuid,current_setting('test.supplier')::uuid,ARRAY[]::uuid[])::text,true);
SELECT pg_temp.assert_true((current_setting('test.adjustment_settlement')::jsonb->>'success')::boolean,'pending supplier credit can be settled in next cycle');
SELECT pg_temp.assert_true((current_setting('test.adjustment_settlement')::jsonb->>'total_cost_usd')::numeric=-7,'next settlement carries the return credit');
SELECT pg_temp.assert_true(public.create_consignment_settlement(
  current_setting('test.adjustment_settlement_operation')::uuid,current_setting('test.supplier')::uuid,ARRAY[]::uuid[])
  =current_setting('test.adjustment_settlement')::jsonb,'credit-only settlement replays after credit is settled');
RESET ROLE;

SELECT pg_temp.login(current_setting('test.disabled'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(NOT public.has_app_role(ARRAY['admin','manager','cashier']),'disabled role rejected');
SELECT pg_temp.assert_true((SELECT count(id)=0 FROM public.products),'disabled catalog blocked');
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.sales_orders),'disabled history blocked');
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.settings),'disabled settings blocked');
SELECT pg_temp.assert_true(NOT (public.complete_sale_v2(gen_random_uuid(),jsonb_build_array(jsonb_build_object(
  'product_id',current_setting('test.product'),'quantity',1,'unit_price_usd',10,'unit_price_syp',100000)),'cash')->>'success')::boolean,'disabled checkout blocked');
SELECT pg_temp.must_deny('SELECT * FROM public.manager_product_data(NULL)','disabled manager RPC blocked');
RESET ROLE;

SELECT pg_temp.login(gen_random_uuid()::text,'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT count(id)=0 FROM public.products),'missing profile catalog blocked');
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.sales_orders),'missing profile history blocked');
RESET ROLE;

SELECT pg_temp.login(current_setting('test.admin'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(public.is_admin(),'active admin recognized');
SELECT pg_temp.must_deny('UPDATE public.settings SET value=''after''','direct admin settings writes denied');
SELECT pg_temp.assert_true((public.save_settings_v2(gen_random_uuid(),
  '{"store_name":"Test store","store_address":"Test address"}',
  jsonb_build_object('store_name',coalesce((SELECT value FROM public.settings WHERE key='store_name'),''),
    'store_address',coalesce((SELECT value FROM public.settings WHERE key='store_address'),'')))->>'success')::boolean,
  'admin guarded settings write allowed');
SELECT pg_temp.must_deny('UPDATE public.profiles SET is_active=false WHERE id=auth.uid()','admin browser cannot bypass role management');
SELECT pg_temp.must_deny('SELECT public.admin_update_profile(auth.uid(),auth.uid(),NULL,''cashier'',false)','browser admin cannot execute service RPC');
RESET ROLE;

SELECT pg_temp.login('', 'service_role');
SET LOCAL ROLE service_role;
SELECT public.admin_update_profile(current_setting('test.admin')::uuid,current_setting('test.disabled')::uuid,NULL,'manager',true);
SELECT pg_temp.assert_true((SELECT role='manager' AND is_active FROM public.profiles WHERE id=current_setting('test.disabled')::uuid),'trusted admin provisioning works');
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM public.account_access_audit WHERE target_id=current_setting('test.disabled')::uuid AND actor_id=current_setting('test.admin')::uuid),'role change audit recorded');
SELECT pg_temp.must_deny(format('SELECT public.admin_update_profile(%L,%L,NULL,''admin'',true)',current_setting('test.cashier'),current_setting('test.cashier')),'service RPC checks the verified actor');
RESET ROLE;

SELECT pg_temp.login(current_setting('test.cashier'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.account_access_audit),'cashier audit read blocked');
RESET ROLE;

-- Revocation applies immediately even while the old user JWT is still valid.
UPDATE public.profiles SET is_active=false WHERE id=current_setting('test.admin')::uuid;
SELECT pg_temp.login(current_setting('test.admin'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(NOT public.is_admin(),'disabled admin is not admin');
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.settings),'disabled admin settings blocked');
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.account_access_audit),'disabled admin audit blocked');
RESET ROLE;
