-- Run after role_access.sql inside the rollback-only audit transaction.
-- Diagnostic notices record the current rounding and movement behavior.
SELECT set_config('test.audit_product',gen_random_uuid()::text,true),
       set_config('test.audit_sale_op',gen_random_uuid()::text,true);
INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity,is_consignment)
VALUES(current_setting('test.audit_product')::uuid,'Stage 3 synthetic',1,1,1,1,10,false);
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.audit_items',jsonb_build_array(jsonb_build_object(
  'product_id',current_setting('test.audit_product'),'quantity',3,
  'unit_price_usd',0.333333,'unit_price_syp',1))::text,true);
SELECT set_config('test.audit_sale',public.complete_sale_v2(
  current_setting('test.audit_sale_op')::uuid,current_setting('test.audit_items')::jsonb)::text,true);
SELECT pg_temp.assert_true((current_setting('test.audit_sale')::jsonb->>'success')::boolean,'audit sale succeeds');
SELECT pg_temp.assert_true(public.complete_sale_v2(current_setting('test.audit_sale_op')::uuid,
  current_setting('test.audit_items')::jsonb)=current_setting('test.audit_sale')::jsonb,'sale replay returns same result');
SELECT set_config('test.audit_order',current_setting('test.audit_sale')::jsonb->>'order_id',true);
SELECT set_config('test.audit_item',(SELECT id::text FROM public.sales_order_items
  WHERE so_id=current_setting('test.audit_order')::uuid),true);
SELECT set_config('test.audit_return_items',jsonb_build_array(jsonb_build_object(
  'item_id',current_setting('test.audit_item'),'product_id',current_setting('test.audit_product'),'quantity',1))::text,true);
SELECT pg_temp.assert_true((public.create_return_v2(gen_random_uuid(),current_setting('test.audit_order')::uuid,
  'audit',current_setting('test.audit_return_items')::jsonb)->>'success')::boolean,'first partial return succeeds');
SELECT pg_temp.assert_true((public.create_return_v2(gen_random_uuid(),current_setting('test.audit_order')::uuid,
  'audit',current_setting('test.audit_return_items')::jsonb)->>'success')::boolean,'second partial return succeeds');
SELECT o.total_usd AS header_usd,i.line_total_usd AS remaining_line_usd,
       o.total_usd=i.line_total_usd AS totals_match
FROM public.sales_orders o JOIN public.sales_order_items i ON i.so_id=o.id
WHERE o.id=current_setting('test.audit_order')::uuid;
SELECT pg_temp.assert_true((SELECT quantity=9 FROM public.products
  WHERE id=current_setting('test.audit_product')::uuid),'sale and returns preserve stock');
SELECT count(*) AS inventory_movement_rows FROM public.inventory_movements
WHERE product_id=current_setting('test.audit_product')::uuid;
RESET ROLE;
