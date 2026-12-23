-- Run after role_access.sql inside a rollback-only transaction.
SELECT set_config('test.review_product',gen_random_uuid()::text,true);
INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity,is_consignment,supplier_id)
VALUES(current_setting('test.review_product')::uuid,'Review fixture',10,1000,3,300,5,true,current_setting('test.supplier')::uuid);
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.review_sale',public.complete_sale_v2(gen_random_uuid(),jsonb_build_array(
  jsonb_build_object('product_id',current_setting('test.review_product'),'quantity',2,
    'unit_price_usd',10,'unit_price_syp',1000)),'cash')::text,true);
RESET ROLE;
SELECT set_config('test.review_line',(SELECT id::text FROM public.sales_order_items
  WHERE so_id=(current_setting('test.review_sale')::jsonb->>'order_id')::uuid),true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((public.create_consignment_settlement(gen_random_uuid(),current_setting('test.supplier')::uuid,
  ARRAY[current_setting('test.review_line')::uuid])->>'success')::boolean,'fixture settlement');
SELECT pg_temp.assert_true((public.create_return_v2(gen_random_uuid(),
  (current_setting('test.review_sale')::jsonb->>'order_id')::uuid,'Review return',
  jsonb_build_array(jsonb_build_object('item_id',current_setting('test.review_line'),
    'product_id',current_setting('test.review_product'),'quantity',1)))->>'success')::boolean,'fixture return');
RESET ROLE;
SELECT set_config('test.review_adjustment',(SELECT id::text FROM public.consignment_settlement_adjustments
  WHERE sales_order_item_id=current_setting('test.review_line')::uuid AND settlement_id IS NULL),true);
SELECT set_config('test.review_operation',gen_random_uuid()::text,true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(NOT (public.create_reviewed_consignment_settlement(gen_random_uuid(),
  current_setting('test.supplier')::uuid,ARRAY[]::uuid[],ARRAY[]::uuid[],0,0)->>'success')::boolean,
  'unreviewed adjustment rejected');
SELECT pg_temp.assert_true(NOT (public.create_reviewed_consignment_settlement(gen_random_uuid(),
  current_setting('test.supplier')::uuid,ARRAY[]::uuid[],ARRAY[current_setting('test.review_adjustment')::uuid],
  -2,-300)->>'success')::boolean,'changed total rejected');
SELECT set_config('test.review_result',public.create_reviewed_consignment_settlement(
  current_setting('test.review_operation')::uuid,current_setting('test.supplier')::uuid,ARRAY[]::uuid[],
  ARRAY[current_setting('test.review_adjustment')::uuid],-3,-300)::text,true);
SELECT pg_temp.assert_true((current_setting('test.review_result')::jsonb->>'success')::boolean,'reviewed credit settles');
SELECT pg_temp.assert_true(public.create_reviewed_consignment_settlement(
  current_setting('test.review_operation')::uuid,current_setting('test.supplier')::uuid,ARRAY[]::uuid[],
  ARRAY[current_setting('test.review_adjustment')::uuid],-3,-300)=current_setting('test.review_result')::jsonb,'replay is idempotent');
RESET ROLE;
