-- Historical margins and return-date activity, rolled back by the audit runner.
RESET ROLE;
SELECT set_config('test.rep_product',gen_random_uuid()::text,true);
INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity,is_consignment)
VALUES(current_setting('test.rep_product')::uuid,'Report historical audit',10,10000,4,3000,10,false);
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.rep_sale',public.complete_sale_v2(gen_random_uuid(),jsonb_build_array(jsonb_build_object(
  'product_id',current_setting('test.rep_product'),'quantity',2,'unit_price_usd',10,'unit_price_syp',10000)))::text,true);
SELECT pg_temp.assert_true((current_setting('test.rep_sale')::jsonb->>'success')::boolean,'report sale created');
SELECT set_config('test.rep_order',current_setting('test.rep_sale')::jsonb->>'order_id',true);
SELECT set_config('test.rep_item',(SELECT id::text FROM public.sales_order_items WHERE so_id=current_setting('test.rep_order')::uuid),true);
SELECT pg_temp.assert_true((public.create_return_v2(gen_random_uuid(),current_setting('test.rep_order')::uuid,'audit',
  jsonb_build_array(jsonb_build_object('item_id',current_setting('test.rep_item'),'product_id',current_setting('test.rep_product'),'quantity',1)))->>'success')::boolean,'report return created');
RESET ROLE;
UPDATE public.sales_orders SET business_date='2020-01-01' WHERE id=current_setting('test.rep_order')::uuid;
UPDATE public.returns SET created_at='2020-01-02 12:00:00+00' WHERE so_id=current_setting('test.rep_order')::uuid;
UPDATE public.products SET cost_syp=9000 WHERE id=current_setting('test.rep_product')::uuid;
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((public.get_sales_report('2020-01-01','2020-01-01')->'profit_summary'->>'profit_syp')::numeric=7000,
  'historical SYP margin uses sale cost snapshot');
SELECT pg_temp.assert_true((public.get_sales_report('2020-01-02','2020-01-02')->'return_activity'->>'refund_syp')::numeric=10000,
  'return activity follows return date');
SELECT pg_temp.assert_true((public.get_sales_report('2020-01-01','2020-01-01')->'return_activity'->>'line_count')::integer=0,
  'return activity excludes sale date');
SELECT pg_temp.assert_true(EXISTS(SELECT 1 FROM jsonb_array_elements(public.get_sales_report('2020-01-01','2020-01-01')->'top_products') p
  WHERE p->>'product_id'=current_setting('test.rep_product') AND (p->>'profit_syp')::numeric=7000),'product historical margin');
RESET ROLE;
