-- Runs inside the rollback-only suite after role_access.sql.
SELECT set_config('test.legacy_product',gen_random_uuid()::text,true),
  set_config('test.new_supplier',gen_random_uuid()::text,true);
INSERT INTO public.suppliers(id,name) VALUES(current_setting('test.new_supplier')::uuid,'Changed supplier');
INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity,is_consignment,supplier_id)
VALUES(current_setting('test.legacy_product')::uuid,'Legacy consignment',10,1000,7,700,5,true,
  current_setting('test.supplier')::uuid);
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.legacy_sale',public.complete_sale_v2(gen_random_uuid(),jsonb_build_array(
  jsonb_build_object('product_id',current_setting('test.legacy_product'),'quantity',1,
    'unit_price_usd',10,'unit_price_syp',1000)),'cash')::text,true);
SELECT pg_temp.assert_true((current_setting('test.legacy_sale')::jsonb->>'success')::boolean,'fixture sale');
RESET ROLE;

SELECT set_config('test.legacy_line',(SELECT id::text FROM public.sales_order_items
  WHERE so_id=(current_setting('test.legacy_sale')::jsonb->>'order_id')::uuid),true);
UPDATE public.sales_order_items SET snapshot_source='legacy_unknown',unit_cost_usd_snapshot=NULL,
  unit_cost_syp_snapshot=NULL,supplier_id_snapshot=NULL,supplier_name_snapshot=NULL,is_consignment_snapshot=NULL
WHERE id=current_setting('test.legacy_line')::uuid;
UPDATE public.products SET cost_usd=99,cost_syp=9900,supplier_id=current_setting('test.new_supplier')::uuid
WHERE id=current_setting('test.legacy_product')::uuid;
UPDATE public.sales_orders SET business_date='2001-01-01'
WHERE id=(current_setting('test.legacy_sale')::jsonb->>'order_id')::uuid;
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(NOT (public.create_consignment_settlement(gen_random_uuid(),
  current_setting('test.new_supplier')::uuid,ARRAY[current_setting('test.legacy_line')::uuid])->>'success')::boolean,
  'unknown historical supplier and cost cannot be settled using current catalog');
SELECT pg_temp.assert_true((public.get_sales_report('2001-01-01','2001-01-01',10)->'profit_summary'->>'cost_coverage_ratio')::numeric=0,
  'unknown historical cost has no report coverage');
RESET ROLE;
-- Even a legacy row populated with current catalog values is unverified.
UPDATE public.sales_order_items SET unit_cost_usd_snapshot=99,unit_cost_syp_snapshot=9900,
  supplier_id_snapshot=current_setting('test.new_supplier')::uuid,is_consignment_snapshot=true
WHERE id=current_setting('test.legacy_line')::uuid;
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(NOT (public.create_consignment_settlement(gen_random_uuid(),
  current_setting('test.new_supplier')::uuid,ARRAY[current_setting('test.legacy_line')::uuid])->>'success')::boolean,
  'legacy source cannot be settled even when populated');
SELECT pg_temp.assert_true((public.get_sales_report('2001-01-01','2001-01-01',10)->'profit_summary'->>'cost_coverage_ratio')::numeric=0,
  'legacy source remains outside report coverage');
RESET ROLE;

-- A new sale keeps its captured supplier and costs after catalog changes.
SET LOCAL ROLE authenticated;
SELECT set_config('test.verified_sale',public.complete_sale_v2(gen_random_uuid(),jsonb_build_array(
  jsonb_build_object('product_id',current_setting('test.legacy_product'),'quantity',1,
    'unit_price_usd',100,'unit_price_syp',10000)),'cash')::text,true);
SELECT pg_temp.assert_true((current_setting('test.verified_sale')::jsonb->>'success')::boolean,'verified sale');
RESET ROLE;
SELECT set_config('test.verified_line',(SELECT id::text FROM public.sales_order_items
  WHERE so_id=(current_setting('test.verified_sale')::jsonb->>'order_id')::uuid),true);
UPDATE public.products SET cost_usd=3,cost_syp=300,supplier_id=current_setting('test.supplier')::uuid
WHERE id=current_setting('test.legacy_product')::uuid;
SET LOCAL ROLE authenticated;
SELECT set_config('test.verified_settlement',gen_random_uuid()::text,true);
SELECT set_config('test.verified_result',public.create_consignment_settlement(
  current_setting('test.verified_settlement')::uuid,current_setting('test.new_supplier')::uuid,
  ARRAY[current_setting('test.verified_line')::uuid])::text,true);
SELECT pg_temp.assert_true((current_setting('test.verified_result')::jsonb->>'success')::boolean
  AND (current_setting('test.verified_result')::jsonb->>'total_cost_usd')::numeric=99,
  'settlement uses sale-time supplier and cost');
SELECT pg_temp.assert_true(public.create_consignment_settlement(current_setting('test.verified_settlement')::uuid,
  current_setting('test.new_supplier')::uuid,ARRAY[current_setting('test.verified_line')::uuid])
  =current_setting('test.verified_result')::jsonb,'verified settlement replay');
SELECT pg_temp.assert_true((public.create_return_v2(gen_random_uuid(),
  (current_setting('test.verified_sale')::jsonb->>'order_id')::uuid,'Return after settlement',
  jsonb_build_array(jsonb_build_object('item_id',current_setting('test.verified_line'),
    'product_id',current_setting('test.legacy_product'),'quantity',1)))->>'success')::boolean,
  'return after verified settlement');
RESET ROLE;
SELECT pg_temp.assert_true(EXISTS(SELECT 1 FROM public.consignment_settlement_adjustments
  WHERE sales_order_item_id=current_setting('test.verified_line')::uuid
    AND supplier_id=current_setting('test.new_supplier')::uuid AND amount_usd=-99
    AND source='return_after_settlement'),'return credit uses original settlement cost and supplier');

-- Separate lines for the same product must retain their own settlement identity.
SET LOCAL ROLE authenticated;
SELECT set_config('test.duplicate_sale',public.complete_sale_v2(gen_random_uuid(),jsonb_build_array(
  jsonb_build_object('product_id',current_setting('test.legacy_product'),'quantity',1,'unit_price_usd',10,'unit_price_syp',1000),
  jsonb_build_object('product_id',current_setting('test.legacy_product'),'quantity',1,'unit_price_usd',11,'unit_price_syp',1100)
),'cash')::text,true);
SELECT pg_temp.assert_true((current_setting('test.duplicate_sale')::jsonb->>'success')::boolean,'duplicate product sale');
SELECT set_config('test.duplicate_line',(SELECT id::text FROM public.sales_order_items
  WHERE so_id=(current_setting('test.duplicate_sale')::jsonb->>'order_id')::uuid
  ORDER BY created_at DESC,id DESC LIMIT 1),true);
SELECT pg_temp.assert_true((public.create_consignment_settlement(gen_random_uuid(),current_setting('test.supplier')::uuid,
  ARRAY[current_setting('test.duplicate_line')::uuid])->>'success')::boolean,'settle second duplicate line');
SELECT pg_temp.assert_true((public.create_return_v2(gen_random_uuid(),
  (current_setting('test.duplicate_sale')::jsonb->>'order_id')::uuid,'Return second line',
  jsonb_build_array(jsonb_build_object('item_id',current_setting('test.duplicate_line'),
    'product_id',current_setting('test.legacy_product'),'quantity',1)))->>'success')::boolean,'return second duplicate line');
RESET ROLE;
SELECT pg_temp.assert_true(EXISTS(SELECT 1 FROM public.consignment_settlement_adjustments
  WHERE sales_order_item_id=current_setting('test.duplicate_line')::uuid AND amount_usd=-3),
  'return credit belongs to the returned line');

-- A legacy credit with populated amounts must still have verified sale evidence.
UPDATE public.consignment_settlement_adjustments SET sales_order_item_id=current_setting('test.legacy_line')::uuid
WHERE sales_order_item_id=current_setting('test.verified_line')::uuid;
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(NOT (public.create_consignment_settlement(gen_random_uuid(),
  current_setting('test.new_supplier')::uuid,ARRAY[]::uuid[])->>'success')::boolean,
  'unverified historical credit cannot be settled');
RESET ROLE;
