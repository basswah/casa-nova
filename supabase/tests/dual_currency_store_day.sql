-- Run after role_access.sql and reporting.sql in the isolated audit transaction.
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.currency_purchase',public.create_purchase_invoice_v2(
  gen_random_uuid(),jsonb_build_object('supplier_id',current_setting('test.supplier'),'order_date','2026-12-21'),
  jsonb_build_array(jsonb_build_object('product_id',current_setting('test.product'),
    'quantity',3,'unit_price_usd',1,'unit_price_syp',1.4)))::text,true);
SELECT pg_temp.assert_true((current_setting('test.currency_purchase')::jsonb->>'success')::boolean,
  'fractional lira purchase succeeds');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT total_usd=3 AND total_syp=4.2 AND order_date='2026-12-21'::date
  FROM public.purchase_orders WHERE id=(current_setting('test.currency_purchase')::jsonb->>'order_id')::uuid),
  'purchase header matches displayed totals and submitted store day');
SELECT pg_temp.assert_true((SELECT line_total_usd=3 AND line_total_syp=4.2
  FROM public.purchase_order_items WHERE po_id=(current_setting('test.currency_purchase')::jsonb->>'order_id')::uuid),
  'purchase generated line matches displayed totals');

SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT set_config('test.currency_sale',public.complete_sale_v2(gen_random_uuid(),
  jsonb_build_array(jsonb_build_object('product_id',current_setting('test.product'),
    'quantity',3,'unit_price_usd',1,'unit_price_syp',1.4)),'cash')::text,true);
SELECT pg_temp.assert_true((current_setting('test.currency_sale')::jsonb->>'success')::boolean,
  'fractional lira sale succeeds');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT total_usd=3 AND total_syp=4.2 FROM public.sales_orders
  WHERE id=(current_setting('test.currency_sale')::jsonb->>'order_id')::uuid),
  'sale header matches stored line totals');
SELECT pg_temp.assert_true((SELECT line_total_usd=3 AND line_total_syp=4.2 FROM public.sales_order_items
  WHERE so_id=(current_setting('test.currency_sale')::jsonb->>'order_id')::uuid),
  'sale generated line retains fractional lira');

WITH inserted AS (
  INSERT INTO public.sales_orders(total_usd,total_syp,payment_method,status,created_by,created_at)
  VALUES(0,0,'cash','completed',current_setting('test.manager')::uuid,'2026-12-20 22:30:00+00')
  RETURNING business_date,order_date
)
SELECT pg_temp.assert_true(business_date='2026-12-21'::date AND order_date='2026-12-21'::date,
  'sale store day uses Damascus at the UTC boundary') FROM inserted;
