-- Run inside a transaction that is rolled back on a disposable database.
CREATE FUNCTION pg_temp.b01_assert(ok boolean, message text) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN
  IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'B01: %', message; END IF;
END $$;
CREATE FUNCTION pg_temp.b01_login(uid uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  PERFORM set_config('request.jwt.claim.sub',coalesce(uid::text,''),true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',uid,'role','authenticated')::text,true);
END $$;
CREATE FUNCTION pg_temp.b01_denied(statement text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  BEGIN EXECUTE statement;
  EXCEPTION WHEN insufficient_privilege THEN RETURN;
    WHEN raise_exception THEN IF SQLERRM IN ('Forbidden','Operation ID conflict') THEN RETURN; END IF; RAISE;
  END;
  RAISE EXCEPTION 'B01: expected denial: %',statement;
END $$;
DO $$ BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO authenticated,anon',
    (SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.b01_assert(boolean,text),pg_temp.b01_login(uuid),pg_temp.b01_denied(text)
  TO authenticated,anon;
SELECT set_config('b01.admin',gen_random_uuid()::text,true),
  set_config('b01.manager',gen_random_uuid()::text,true),
  set_config('b01.cashier',gen_random_uuid()::text,true),
  set_config('b01.disabled',gen_random_uuid()::text,true),
  set_config('b01.order',gen_random_uuid()::text,true),
  set_config('b01.product',gen_random_uuid()::text,true),
  set_config('b01.supplier',gen_random_uuid()::text,true),
  set_config('b01.operation',gen_random_uuid()::text,true);
INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data,aud,role)
SELECT current_setting('b01.'||x)::uuid,current_setting('b01.'||x)||'@b01.invalid','{}','{}','authenticated','authenticated'
FROM unnest(ARRAY['admin','manager','cashier','disabled']) x;
UPDATE public.profiles SET role='admin',is_active=true WHERE id=current_setting('b01.admin')::uuid;
UPDATE public.profiles SET role='manager',is_active=true WHERE id=current_setting('b01.manager')::uuid;
UPDATE public.profiles SET is_active=true WHERE id=current_setting('b01.cashier')::uuid;
INSERT INTO public.suppliers(id,name) VALUES(current_setting('b01.supplier')::uuid,'B01 supplier');
INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity,is_consignment,supplier_id)
VALUES(current_setting('b01.product')::uuid,'B01 product',10,1000,4,400,20,true,current_setting('b01.supplier')::uuid);
INSERT INTO public.purchase_orders(id,order_date,total_usd,total_syp,status,created_by)
VALUES(current_setting('b01.order')::uuid,current_date,0,0,'pending',current_setting('b01.manager')::uuid);

SELECT pg_temp.b01_assert(NOT has_column_privilege('authenticated','public.sales_order_items','unit_cost_usd_snapshot','SELECT'),
  'shared API role cannot read cost directly');
SELECT pg_temp.b01_assert(NOT has_column_privilege('authenticated','public.sales_order_items','supplier_id_snapshot','SELECT'),
  'shared API role cannot read supplier directly');
SELECT pg_temp.b01_assert(NOT has_column_privilege('authenticated','public.sales_order_items','unit_cost_syp_snapshot','SELECT')
  AND NOT has_column_privilege('authenticated','public.sales_order_items','supplier_name_snapshot','SELECT'),
  'other sensitive snapshot columns are private');
SELECT pg_temp.b01_assert(NOT has_table_privilege('authenticated','public.sales_orders','INSERT'), 'no direct sale insert');
SELECT pg_temp.b01_assert(NOT has_table_privilege('authenticated','public.purchase_orders','UPDATE'), 'no direct purchase update');
SELECT pg_temp.b01_assert(NOT has_function_privilege('anon','public.get_consignment_sale_items_page(timestamptz,uuid,integer)','EXECUTE'),
  'anonymous cannot execute reader');
SELECT pg_temp.b01_assert(NOT has_function_privilege('authenticated','public.complete_sale(numeric,numeric,jsonb,text)','EXECUTE'),
  'legacy unkeyed sale cannot be called directly');
SELECT pg_temp.b01_assert(NOT has_function_privilege('authenticated','public.receive_stock(uuid,integer,numeric,numeric)','EXECUTE')
  AND NOT has_function_privilege('authenticated','public.adjust_stock(uuid,integer,text)','EXECUTE'),
  'legacy unkeyed stock writes are blocked');

SELECT pg_temp.b01_login(NULL);
SET LOCAL ROLE anon;
SELECT pg_temp.b01_denied('SELECT public.get_consignment_sale_items_page(NULL,NULL,500)');
RESET ROLE;

SELECT pg_temp.b01_login(current_setting('b01.cashier')::uuid);
SET LOCAL ROLE authenticated;
SELECT pg_temp.b01_denied('SELECT public.get_consignment_sale_items_page(NULL,NULL,500)');
SELECT pg_temp.b01_denied(format('SELECT public.cancel_pending_purchase_order(%L,%L)',current_setting('b01.operation'),current_setting('b01.order')));
SELECT pg_temp.b01_denied('SELECT unit_cost_usd_snapshot FROM public.sales_order_items');
SELECT count(id) FROM public.sales_order_items;
SELECT set_config('b01.sale',public.complete_sale_v2(gen_random_uuid(),jsonb_build_array(jsonb_build_object(
  'product_id',current_setting('b01.product'),'quantity',2,'unit_price_usd',10,
  'unit_price_syp',round(10*(SELECT value::numeric FROM public.settings WHERE key='exchange_rate')))),'cash')::text,true);
SELECT pg_temp.b01_assert((current_setting('b01.sale')::jsonb->>'success')::boolean,'cashier checkout via RPC');
RESET ROLE;
SELECT pg_temp.b01_login(current_setting('b01.disabled')::uuid);
SET LOCAL ROLE authenticated;
SELECT pg_temp.b01_denied('SELECT public.get_consignment_sale_items_page(NULL,NULL,500)');
RESET ROLE;
SELECT pg_temp.b01_login(current_setting('b01.manager')::uuid);
SET LOCAL ROLE authenticated;
SELECT public.get_consignment_sale_items_page(NULL,NULL,500);
SELECT pg_temp.b01_denied('INSERT INTO public.sales_orders(total_usd,total_syp,status) VALUES(1,1,''completed'')');
SELECT pg_temp.b01_denied(format('UPDATE public.purchase_orders SET status=''cancelled'' WHERE id=%L',current_setting('b01.order')));
SELECT pg_temp.b01_assert((SELECT count(*)=1 FROM public.get_consignment_sale_items_page(NULL,NULL,500)
  WHERE so_id=(current_setting('b01.sale')::jsonb->>'order_id')::uuid AND unit_cost_usd_snapshot=4
    AND supplier_id_snapshot=current_setting('b01.supplier')::uuid),'manager reads verified snapshot');
SELECT pg_temp.b01_assert((SELECT count(*)=0 FROM public.get_consignment_sale_items_page(
  (SELECT created_at FROM public.sales_order_items WHERE so_id=(current_setting('b01.sale')::jsonb->>'order_id')::uuid),
  (SELECT id FROM public.sales_order_items WHERE so_id=(current_setting('b01.sale')::jsonb->>'order_id')::uuid),500)
  WHERE so_id=(current_setting('b01.sale')::jsonb->>'order_id')::uuid),
  'cursor excludes the returned row');
SELECT set_config('b01.result',public.cancel_pending_purchase_order(current_setting('b01.operation')::uuid,current_setting('b01.order')::uuid)::text,true);
SELECT pg_temp.b01_assert((current_setting('b01.result')::jsonb->>'success')::boolean,'cancel succeeded');
SELECT pg_temp.b01_assert(public.cancel_pending_purchase_order(current_setting('b01.operation')::uuid,current_setting('b01.order')::uuid)
  =current_setting('b01.result')::jsonb,'replay returns same result');
SELECT pg_temp.b01_assert((public.get_operation_status(current_setting('b01.operation')::uuid,'purchase_order_cancel')->>'found')::boolean,
  'typed recovery finds cancellation');
SELECT pg_temp.b01_denied(format('SELECT public.cancel_pending_purchase_order(%L,%L)',current_setting('b01.operation'),gen_random_uuid()));
SELECT set_config('b01.invoice',public.create_purchase_invoice_v2(gen_random_uuid(),jsonb_build_object(
  'supplier_id',current_setting('b01.supplier'),'order_date',current_date),jsonb_build_array(jsonb_build_object(
  'product_id',current_setting('b01.product'),'quantity',1,'unit_price_usd',4,'unit_price_syp',400)))::text,true);
SELECT pg_temp.b01_assert((current_setting('b01.invoice')::jsonb->>'success')::boolean,'manager purchase RPC');
SELECT pg_temp.b01_assert(NOT (public.cancel_pending_purchase_order(gen_random_uuid(),
  (current_setting('b01.invoice')::jsonb->>'order_id')::uuid)->>'success')::boolean,'received order cannot be cancelled');
RESET ROLE;
SELECT pg_temp.b01_assert((SELECT status='cancelled' FROM public.purchase_orders WHERE id=current_setting('b01.order')::uuid),
  'order cancelled');
SELECT pg_temp.b01_login(current_setting('b01.admin')::uuid);
SET LOCAL ROLE authenticated;
SELECT public.get_consignment_sale_items_page(NULL,NULL,1);
SELECT pg_temp.b01_assert(NOT (public.get_operation_status(current_setting('b01.operation')::uuid,'purchase_order_cancel')->>'found')::boolean,
  'other actor cannot recover operation');
RESET ROLE;
