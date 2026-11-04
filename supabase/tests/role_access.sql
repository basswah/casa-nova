-- Transactional integration tests. The runner always rolls these fixtures back.
CREATE TEMP TABLE security_test_context(value text);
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
UPDATE public.products SET quantity=0 WHERE id=current_setting('test.product')::uuid;
SELECT pg_temp.assert_true((SELECT quantity=100 FROM public.products WHERE id=current_setting('test.product')::uuid),'cashier stock write blocked');
SELECT set_config('test.checkout', public.complete_sale(0,0,jsonb_build_array(jsonb_build_object(
  'product_id',current_setting('test.product'),'quantity',2,'unit_price_usd',10,'unit_price_syp',100000)))::text,true);
SELECT pg_temp.assert_true((current_setting('test.checkout')::jsonb->>'success')::boolean,'cashier checkout RPC');
SELECT pg_temp.assert_true((SELECT total_usd=20 AND total_syp=200000 FROM public.sales_orders
  WHERE id=(current_setting('test.checkout')::jsonb->>'order_id')::uuid),'header totals cannot be forged');
SELECT pg_temp.assert_true((SELECT quantity=98 FROM public.products WHERE id=current_setting('test.product')::uuid),'checkout deducts stock');
SELECT pg_temp.assert_true(NOT (public.complete_sale(1,1,'[]')->>'success')::boolean,'empty checkout rejected');
SELECT pg_temp.assert_true(NOT (public.receive_stock(current_setting('test.product')::uuid,1,1,1)->>'success')::boolean,'cashier receive_stock rejected');
SELECT pg_temp.must_deny('SELECT public.bulk_update_syp_prices(10000)','cashier bulk pricing rejected');
SELECT pg_temp.must_deny('SELECT public.admin_update_profile(auth.uid(),auth.uid(),NULL,''admin'',true)','cashier admin RPC rejected');
SELECT set_config('test.return',jsonb_build_array((SELECT jsonb_build_object(
  'item_id',id,'product_id',product_id,'quantity',1) FROM public.sales_order_items
  WHERE so_id=(current_setting('test.checkout')::jsonb->>'order_id')::uuid))::text,true);
SELECT pg_temp.assert_true((public.create_return((current_setting('test.checkout')::jsonb->>'order_id')::uuid,'Test',current_setting('test.return')::jsonb)->>'success')::boolean,'cashier return RPC');
SELECT pg_temp.assert_true((SELECT quantity=99 FROM public.products WHERE id=current_setting('test.product')::uuid),'return restores stock');
SELECT pg_temp.assert_true((public.create_return((current_setting('test.checkout')::jsonb->>'order_id')::uuid,'Test',current_setting('test.return')::jsonb)->>'success')::boolean,'return remaining unit');
SELECT pg_temp.assert_true(NOT (public.create_return((current_setting('test.checkout')::jsonb->>'order_id')::uuid,'Test',current_setting('test.return')::jsonb)->>'success')::boolean,'repeated return cannot refund twice');
RESET ROLE;

SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT (x->>'cost_usd')::numeric=4 FROM public.manager_product_data(ARRAY[current_setting('test.product')::uuid]) x),'manager reads costs via guarded RPC');
UPDATE public.products SET quantity=101 WHERE id=current_setting('test.product')::uuid;
SELECT pg_temp.assert_true((SELECT quantity=101 FROM public.products WHERE id=current_setting('test.product')::uuid),'manager stock write allowed');
SELECT pg_temp.must_deny('UPDATE public.profiles SET role=''admin'' WHERE id=auth.uid()','manager cannot promote');
SELECT pg_temp.must_deny('INSERT INTO public.settings(key,value) VALUES(''__forbidden_test'',''bad'')','manager settings insert rejected');
UPDATE public.settings SET value='bad' WHERE key='__security_test_'||current_setting('test.product');
SELECT pg_temp.assert_true((SELECT value='before' FROM public.settings WHERE key='__security_test_'||current_setting('test.product')),'manager settings update rejected');
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM public.suppliers WHERE id=current_setting('test.supplier')::uuid),'manager supplier read allowed');
RESET ROLE;

SELECT pg_temp.login(current_setting('test.disabled'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(NOT public.has_app_role(ARRAY['admin','manager','cashier']),'disabled role rejected');
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.products),'disabled catalog blocked');
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.sales_orders),'disabled history blocked');
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.settings),'disabled settings blocked');
SELECT pg_temp.assert_true(NOT (public.complete_sale(10,100000,jsonb_build_array(jsonb_build_object(
  'product_id',current_setting('test.product'),'quantity',1,'unit_price_usd',10,'unit_price_syp',100000)))->>'success')::boolean,'disabled checkout blocked');
SELECT pg_temp.must_deny('SELECT * FROM public.manager_product_data(NULL)','disabled manager RPC blocked');
RESET ROLE;

SELECT pg_temp.login(gen_random_uuid()::text,'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.products),'missing profile catalog blocked');
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.sales_orders),'missing profile history blocked');
RESET ROLE;

SELECT pg_temp.login(current_setting('test.admin'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(public.is_admin(),'active admin recognized');
UPDATE public.settings SET value='after' WHERE key='__security_test_'||current_setting('test.product');
SELECT pg_temp.assert_true((SELECT value='after' FROM public.settings WHERE key='__security_test_'||current_setting('test.product')),'admin settings write allowed');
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
