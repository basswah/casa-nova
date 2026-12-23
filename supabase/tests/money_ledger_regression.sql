-- Run inside the rollback-only audit suite after role_access.sql.
SELECT set_config('test.b02_product',gen_random_uuid()::text,true),
       set_config('test.b02_op',gen_random_uuid()::text,true);
INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity,is_consignment)
VALUES(current_setting('test.b02_product')::uuid,'B02 fractional audit',1,1,1,1,10,false);
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.b02_items',jsonb_build_array(jsonb_build_object(
  'product_id',current_setting('test.b02_product'),'quantity',3,
  'unit_price_usd',0.333333,'unit_price_syp',333.333333))::text,true);
SELECT set_config('test.b02_sale',public.complete_sale_v2(current_setting('test.b02_op')::uuid,
  current_setting('test.b02_items')::jsonb)::text,true);
SELECT pg_temp.assert_true((current_setting('test.b02_sale')::jsonb->>'success')::boolean,'fractional sale');
SELECT set_config('test.b02_order',current_setting('test.b02_sale')::jsonb->>'order_id',true);
SELECT set_config('test.b02_item',(SELECT id::text FROM public.sales_order_items
  WHERE so_id=current_setting('test.b02_order')::uuid),true);
SELECT set_config('test.b02_return_items',jsonb_build_array(jsonb_build_object(
  'item_id',current_setting('test.b02_item'),'product_id',current_setting('test.b02_product'),'quantity',1))::text,true);
SELECT set_config('test.b02_return_op',gen_random_uuid()::text,true);
SELECT pg_temp.assert_true((public.create_return_v2(current_setting('test.b02_return_op')::uuid,
  current_setting('test.b02_order')::uuid,'audit',current_setting('test.b02_return_items')::jsonb)->>'success')::boolean,'first return');
SELECT pg_temp.assert_true((public.create_return_v2(current_setting('test.b02_return_op')::uuid,
  current_setting('test.b02_order')::uuid,'audit',current_setting('test.b02_return_items')::jsonb)->>'success')::boolean,'return replay');
SELECT pg_temp.assert_true((public.create_return_v2(gen_random_uuid(),
  current_setting('test.b02_order')::uuid,'audit',current_setting('test.b02_return_items')::jsonb)->>'success')::boolean,'second return');
SELECT pg_temp.assert_true((SELECT o.total_usd=i.line_total_usd AND o.total_syp=i.line_total_syp
  AND o.total_usd=0.33 AND o.total_syp=333.33
  FROM public.sales_orders o JOIN public.sales_order_items i ON i.so_id=o.id
  WHERE o.id=current_setting('test.b02_order')::uuid),'header equals remaining lines');
SELECT pg_temp.assert_true(EXISTS (
  SELECT 1 FROM jsonb_array_elements(public.get_sales_report(
    (SELECT business_date FROM public.sales_orders WHERE id=current_setting('test.b02_order')::uuid),
    (SELECT business_date FROM public.sales_orders WHERE id=current_setting('test.b02_order')::uuid),50
  )->'top_products') p
  WHERE p->>'product_id'=current_setting('test.b02_product') AND (p->>'profit_usd')::numeric=-0.67
),'report uses rounded stored revenue');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT count(*)=2 AND sum(refund_usd)=0.67 AND sum(refund_syp)=666.67
  AND max(refund_usd)=0.34 AND max(refund_syp)=333.34
  FROM public.returns WHERE so_id=current_setting('test.b02_order')::uuid),'rounded refund amounts');
SELECT pg_temp.assert_true((SELECT count(*)=3 AND sum(quantity_delta)=-1
  FROM public.inventory_movements WHERE source_id=current_setting('test.b02_order')::uuid
    OR source_id IN (SELECT id FROM public.returns WHERE so_id=current_setting('test.b02_order')::uuid)),
  'one movement per sale and return including replay');
SELECT pg_temp.assert_true((SELECT quantity=9 FROM public.products
  WHERE id=current_setting('test.b02_product')::uuid),'stock matches ledger');
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(NOT (public.create_return_v2(gen_random_uuid(),
  current_setting('test.b02_order')::uuid,'invalid',
  (current_setting('test.b02_return_items')::jsonb || jsonb_build_array(jsonb_build_object(
    'item_id',gen_random_uuid(),'product_id',current_setting('test.b02_product'),'quantity',1)))
  )->>'success')::boolean,'invalid second line rejects entire return');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT quantity=9 FROM public.products
  WHERE id=current_setting('test.b02_product')::uuid),'failed return rolls back stock');
SELECT pg_temp.assert_true((SELECT count(*)=2 FROM public.returns
  WHERE so_id=current_setting('test.b02_order')::uuid),'failed return rolls back documents');
SELECT pg_temp.assert_true((SELECT count(*)=3 FROM public.inventory_movements
  WHERE source_id=current_setting('test.b02_order')::uuid OR source_id IN (
    SELECT id FROM public.returns WHERE so_id=current_setting('test.b02_order')::uuid
  )),'failed return rolls back movements');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((public.create_return_v2(gen_random_uuid(),
  current_setting('test.b02_order')::uuid,'final',current_setting('test.b02_return_items')::jsonb)->>'success')::boolean,
  'final return');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT total_usd=0 AND total_syp=0 AND status='cancelled'
  FROM public.sales_orders WHERE id=current_setting('test.b02_order')::uuid),'full return closes sale');
SELECT pg_temp.assert_true((SELECT sum(refund_usd)=1 AND sum(refund_syp)=1000 FROM public.returns
  WHERE so_id=current_setting('test.b02_order')::uuid),'refunds equal original sale in both currencies');
SELECT pg_temp.assert_true((SELECT quantity=10 FROM public.products
  WHERE id=current_setting('test.b02_product')::uuid),'full return restores stock');
