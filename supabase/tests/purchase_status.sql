-- Run after role_access.sql and purchase_retries.sql in the rollback suite.
CREATE FUNCTION pg_temp.try_purchase_status(order_id uuid, new_status text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE affected integer;
BEGIN
  UPDATE public.purchase_orders SET status=new_status WHERE id=order_id;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN CASE WHEN affected=0 THEN 'invisible' ELSE 'updated' END;
EXCEPTION
  WHEN check_violation THEN RETURN 'blocked';
  WHEN insufficient_privilege THEN RETURN 'denied';
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.try_purchase_status(uuid,text) TO anon, authenticated;
UPDATE public.profiles SET is_active=true WHERE id=current_setting('test.admin')::uuid;
UPDATE public.profiles SET is_active=false WHERE id=current_setting('test.disabled')::uuid;
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.status_invoice',public.create_purchase_invoice_v2(gen_random_uuid(),
  jsonb_build_object('supplier_id',current_setting('test.supplier'),'order_date',current_date),
  jsonb_build_array(jsonb_build_object('product_id',current_setting('test.product'),
    'quantity',2,'unit_price_usd',5,'unit_price_syp',500)))::text,true);
SELECT pg_temp.assert_true((current_setting('test.status_invoice')::jsonb->>'success')::boolean,'received fixture created');
SELECT set_config('test.received_id',current_setting('test.status_invoice')::jsonb->>'order_id',true);
SELECT set_config('test.status_quantity',(SELECT quantity::text FROM public.products
  WHERE id=current_setting('test.product')::uuid),true);
RESET ROLE;
SELECT set_config('test.pending_id',gen_random_uuid()::text,true);
INSERT INTO public.purchase_orders(id,supplier_id,status,created_by)
VALUES(current_setting('test.pending_id')::uuid,current_setting('test.supplier')::uuid,'pending',current_setting('test.manager')::uuid);
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(pg_temp.try_purchase_status(current_setting('test.received_id')::uuid,'cancelled')='denied',
  'manager cannot write purchase status directly');
SELECT pg_temp.assert_true(NOT (public.cancel_pending_purchase_order(gen_random_uuid(),current_setting('test.received_id')::uuid)->>'success')::boolean,
  'manager cannot cancel received purchase');
SELECT pg_temp.assert_true(pg_temp.try_purchase_status(current_setting('test.pending_id')::uuid,'received')='denied',
  'pending purchase cannot bypass receiving stock');
SELECT pg_temp.assert_true((public.cancel_pending_purchase_order(gen_random_uuid(),current_setting('test.pending_id')::uuid)->>'success')::boolean,
  'manager can cancel pending purchase');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.admin'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(NOT (public.cancel_pending_purchase_order(gen_random_uuid(),current_setting('test.received_id')::uuid)->>'success')::boolean,
  'admin cannot cancel received purchase');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.cashier'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(pg_temp.try_purchase_status(current_setting('test.received_id')::uuid,'cancelled') IN ('denied','invisible'),
  'cashier cannot cancel received purchase');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.disabled'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(pg_temp.try_purchase_status(current_setting('test.received_id')::uuid,'cancelled') IN ('denied','invisible'),
  'disabled user cannot cancel received purchase');
RESET ROLE;
SELECT pg_temp.login('','anon');
SET LOCAL ROLE anon;
SELECT pg_temp.assert_true(pg_temp.try_purchase_status(current_setting('test.received_id')::uuid,'cancelled') IN ('denied','invisible'),
  'anonymous user cannot cancel received purchase');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT status='received' FROM public.purchase_orders WHERE id=current_setting('test.received_id')::uuid),
  'received status remains unchanged');
SELECT pg_temp.assert_true((SELECT quantity=current_setting('test.status_quantity')::integer FROM public.products
  WHERE id=current_setting('test.product')::uuid),'rejected status changes leave stock unchanged');
