-- Run after role_access.sql in the rollback-only audit.
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.snapshot_result', public.create_purchase_invoice_v2(
  gen_random_uuid(), jsonb_build_object('supplier_id',current_setting('test.supplier'),'order_date',current_date),
  jsonb_build_array(jsonb_build_object('product_id',current_setting('test.product'),
    'quantity',2,'unit_price_usd',5,'unit_price_syp',500))
)::text,true);
SELECT pg_temp.assert_true((current_setting('test.snapshot_result')::jsonb->>'success')::boolean,
  'snapshot invoice created');
RESET ROLE;
SELECT set_config('test.snapshot_name',(SELECT name FROM public.products
  WHERE id=current_setting('test.product')::uuid),true);
UPDATE public.products SET name='Renamed after purchase' WHERE id=current_setting('test.product')::uuid;
SELECT pg_temp.assert_true((SELECT product_name_snapshot=current_setting('test.snapshot_name')
  FROM public.purchase_order_items WHERE po_id=(current_setting('test.snapshot_result')::jsonb->>'order_id')::uuid),
  'invoice retains purchase-time name');
UPDATE public.purchase_order_items SET product_name_snapshot='Forged name'
  WHERE po_id=(current_setting('test.snapshot_result')::jsonb->>'order_id')::uuid;
SELECT pg_temp.assert_true((SELECT product_name_snapshot=current_setting('test.snapshot_name')
  FROM public.purchase_order_items WHERE po_id=(current_setting('test.snapshot_result')::jsonb->>'order_id')::uuid),
  'snapshot cannot be overwritten');
SELECT pg_temp.assert_true(NOT has_function_privilege('authenticated','public.capture_purchase_item_name()','EXECUTE'),
  'snapshot trigger function is not directly executable');
