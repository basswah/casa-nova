-- Run after role_access.sql and reporting.sql inside the regression transaction.
-- A late invalid line must roll back the order, earlier lines, new products,
-- stock and cost changes, and the operation record.
SELECT set_config('test.failed_purchase_id',gen_random_uuid()::text,true);
SELECT set_config('test.failed_purchase_before',jsonb_build_object(
  'orders',(SELECT count(*) FROM public.purchase_orders),
  'items',(SELECT count(*) FROM public.purchase_order_items),
  'products',(SELECT count(*) FROM public.products),
  'product',(SELECT to_jsonb(p) FROM public.products p WHERE id=current_setting('test.product')::uuid)
)::text,true);
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.failed_purchase_result',public.create_purchase_invoice_v2(
  current_setting('test.failed_purchase_id')::uuid,
  jsonb_build_object('supplier_id',current_setting('test.supplier'),'order_date',current_date),
  jsonb_build_array(
    jsonb_build_object('product_id',current_setting('test.product'),'quantity',2,'unit_price_usd',5,'unit_price_syp',500),
    jsonb_build_object('create_new',true,'product_name','Rollback '||current_setting('test.product'),
      'quantity',1,'unit_price_usd',5,'unit_price_syp',500),
    jsonb_build_object('product_id',current_setting('test.product'),'quantity',0,'unit_price_usd',5,'unit_price_syp',500)
  ))::text,true);
SELECT pg_temp.assert_true(NOT (current_setting('test.failed_purchase_result')::jsonb->>'success')::boolean,
  'third invalid line rejects the purchase');
RESET ROLE;
SELECT pg_temp.assert_true(current_setting('test.failed_purchase_before')::jsonb=jsonb_build_object(
  'orders',(SELECT count(*) FROM public.purchase_orders),
  'items',(SELECT count(*) FROM public.purchase_order_items),
  'products',(SELECT count(*) FROM public.products),
  'product',(SELECT to_jsonb(p) FROM public.products p WHERE id=current_setting('test.product')::uuid)
),'failed purchase rolls back documents, products and stock');
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM public.business_operations
  WHERE operation_id=current_setting('test.failed_purchase_id')::uuid),'failed purchase has no operation record');
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.purchase_start_quantity',
  (SELECT quantity::text FROM public.products WHERE id=current_setting('test.product')::uuid),true);
SELECT set_config('test.purchase_v2_id',gen_random_uuid()::text,true);
SELECT set_config('test.purchase_v2_order',jsonb_build_object(
  'supplier_id',current_setting('test.supplier'),'order_date',current_date)::text,true);
SELECT set_config('test.purchase_v2_items',jsonb_build_array(jsonb_build_object(
  'product_id',current_setting('test.product'),'quantity',2,'unit_price_usd',5,'unit_price_syp',500))::text,true);
SELECT set_config('test.purchase_v2_result',public.create_purchase_invoice_v2(
  current_setting('test.purchase_v2_id')::uuid,current_setting('test.purchase_v2_order')::jsonb,
  current_setting('test.purchase_v2_items')::jsonb)::text,true);
SELECT pg_temp.assert_true((current_setting('test.purchase_v2_result')::jsonb->>'success')::boolean,'purchase v2 succeeds');
SELECT pg_temp.assert_true(public.create_purchase_invoice_v2(current_setting('test.purchase_v2_id')::uuid,
  current_setting('test.purchase_v2_order')::jsonb,current_setting('test.purchase_v2_items')::jsonb)
  =current_setting('test.purchase_v2_result')::jsonb,'purchase retry returns the original result');
SELECT pg_temp.assert_true((SELECT quantity=current_setting('test.purchase_start_quantity')::integer+2
  FROM public.products WHERE id=current_setting('test.product')::uuid),'purchase retry changes stock once');
SELECT pg_temp.assert_true(NOT (public.create_purchase_invoice_v2(current_setting('test.purchase_v2_id')::uuid,
  '{}'::jsonb,current_setting('test.purchase_v2_items')::jsonb)->>'success')::boolean,'purchase ID conflict rejected');
SELECT set_config('test.purchase_return_v2_id',gen_random_uuid()::text,true);
SELECT set_config('test.purchase_return_v2_payload',jsonb_build_object('product_id',current_setting('test.product'),
  'po_id',current_setting('test.purchase_v2_result')::jsonb->>'order_id',
  'purchase_order_item_id',(SELECT id FROM public.purchase_order_items WHERE po_id=(current_setting('test.purchase_v2_result')::jsonb->>'order_id')::uuid LIMIT 1),'quantity',1,'unit_price_usd',5,'unit_price_syp',500)::text,true);
SELECT set_config('test.purchase_return_v2_result',public.create_linked_purchase_return(
  current_setting('test.purchase_return_v2_id')::uuid,current_setting('test.purchase_return_v2_payload')::jsonb)::text,true);
SELECT pg_temp.assert_true((current_setting('test.purchase_return_v2_result')::jsonb->>'success')::boolean,'purchase return succeeds');
SELECT pg_temp.assert_true(public.create_linked_purchase_return(current_setting('test.purchase_return_v2_id')::uuid,
  current_setting('test.purchase_return_v2_payload')::jsonb)=current_setting('test.purchase_return_v2_result')::jsonb,'purchase return replay');
SELECT pg_temp.assert_true(NOT (public.create_linked_purchase_return(current_setting('test.purchase_return_v2_id')::uuid,
  jsonb_set(current_setting('test.purchase_return_v2_payload')::jsonb,'{quantity}','2'))->>'success')::boolean,
  'purchase return ID conflict rejected');
SELECT pg_temp.assert_true(NOT (public.create_linked_purchase_return(gen_random_uuid(),
  jsonb_set(current_setting('test.purchase_return_v2_payload')::jsonb,'{quantity}','2'))->>'success')::boolean,
  'purchase return cannot exceed received quantity');
SELECT set_config('test.purchase_void_id',gen_random_uuid()::text,true);
SELECT set_config('test.purchase_return_id',current_setting('test.purchase_return_v2_result')::jsonb->'purchase_return'->>'id',true);
SELECT pg_temp.assert_true((public.void_purchase_return(current_setting('test.purchase_void_id')::uuid,
  current_setting('test.purchase_return_id')::uuid)->>'success')::boolean,'void purchase return');
SELECT pg_temp.assert_true((public.void_purchase_return(current_setting('test.purchase_void_id')::uuid,
  current_setting('test.purchase_return_id')::uuid)->>'success')::boolean,'void replay succeeds');
SELECT pg_temp.assert_true(NOT (public.void_purchase_return(current_setting('test.purchase_void_id')::uuid,
  gen_random_uuid())->>'success')::boolean,'void ID conflict rejected');
SELECT pg_temp.must_deny('SELECT public.delete_purchase_return(gen_random_uuid())','legacy void is blocked');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT voided_at IS NOT NULL FROM public.purchase_returns
  WHERE id=current_setting('test.purchase_return_id')::uuid),'void retains audit record');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(NOT EXISTS (SELECT 1 FROM public.purchase_returns
  WHERE id=current_setting('test.purchase_return_id')::uuid),'legacy clients must not see voided returns');
-- Stock movement IDs have their own namespace, independent of document operations.
SELECT set_config('test.adjust_id',current_setting('test.purchase_v2_id'),true);
SELECT pg_temp.assert_true((public.adjust_stock(current_setting('test.adjust_id')::uuid,
  current_setting('test.product')::uuid,1,'test adjustment')->>'success')::boolean,'stock adjustment succeeds');
SELECT pg_temp.assert_true((public.adjust_stock(current_setting('test.adjust_id')::uuid,
  current_setting('test.product')::uuid,1,'test adjustment')->>'success')::boolean,'stock adjustment replay');
SELECT pg_temp.assert_true(NOT (public.adjust_stock(current_setting('test.adjust_id')::uuid,
  current_setting('test.product')::uuid,2,'test adjustment')->>'success')::boolean,'stock adjustment conflict rejected');
SELECT pg_temp.assert_true(NOT (public.adjust_stock(gen_random_uuid(),
  current_setting('test.product')::uuid,-1000000,'test adjustment')->>'success')::boolean,'negative stock rejected');
SELECT pg_temp.assert_true((SELECT quantity=current_setting('test.purchase_start_quantity')::integer+3
  FROM public.products WHERE id=current_setting('test.product')::uuid),'replays restore and adjust stock once');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.cashier'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(NOT (public.create_purchase_invoice_v2(gen_random_uuid(),'{}','[]')->>'success')::boolean,
  'cashier cannot create purchases');
SELECT pg_temp.assert_true(NOT (public.adjust_stock(gen_random_uuid(),current_setting('test.product')::uuid,1,'test')->>'success')::boolean,
  'cashier cannot adjust stock');
SELECT pg_temp.assert_true(NOT (public.create_linked_purchase_return(gen_random_uuid(),
  current_setting('test.purchase_return_v2_payload')::jsonb)->>'success')::boolean,'cashier cannot create purchase returns');
SELECT pg_temp.assert_true(NOT (public.void_purchase_return(gen_random_uuid(),
  current_setting('test.purchase_return_id')::uuid)->>'success')::boolean,'cashier cannot void purchase returns');
RESET ROLE;
