-- Synthetic planner sample. Run only on the disposable audit database.
BEGIN;
SET LOCAL statement_timeout='90s';
INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity,is_consignment,created_at)
SELECT md5('audit-perf-product-'||n)::uuid,'Planner product '||n,1,1,1,1,10,false,
  now()-n*interval '1 minute' FROM generate_series(1,10000) n;
INSERT INTO public.sales_orders(id,total_usd,total_syp,status,payment_method,created_at)
SELECT md5('audit-perf-order-'||n)::uuid,1,1,'completed','cash',
  now()-n*interval '1 minute' FROM generate_series(1,20000) n;
INSERT INTO public.sales_order_items(so_id,product_id,quantity,unit_price_usd,unit_price_syp)
SELECT md5('audit-perf-order-'||n)::uuid,md5('audit-perf-product-'||(1+(n%10000)))::uuid,1,1,1
FROM generate_series(1,20000) n;
ANALYZE public.products;
ANALYZE public.sales_orders;
ANALYZE public.sales_order_items;
EXPLAIN (ANALYZE, BUFFERS)
SELECT id,created_at FROM public.products ORDER BY created_at DESC NULLS LAST,id DESC LIMIT 500;
EXPLAIN (ANALYZE, BUFFERS)
SELECT id,business_date FROM public.sales_orders ORDER BY business_date DESC,id DESC LIMIT 200;
EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM public.sales_order_items WHERE so_id=md5('audit-perf-order-100')::uuid
ORDER BY created_at DESC,id DESC LIMIT 500;
EXPLAIN (ANALYZE, BUFFERS)
SELECT sum(i.line_total_usd) FROM public.sales_order_items i
JOIN public.sales_orders o ON o.id=i.so_id
WHERE o.status='completed' AND o.business_date BETWEEN current_date-1 AND current_date;
ROLLBACK;
