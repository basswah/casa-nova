-- Read-only checks for the hosted project. Run each SELECT independently.
-- These queries do not exercise writes, REST authentication, or concurrency.

-- Inventory
select count(*) as products,
  count(*) filter (where quantity < 0) as negative_stock,
  count(*) filter (where price_usd < 0 or price_syp < 0 or cost_usd < 0 or cost_syp < 0) as negative_money,
  count(*) filter (where is_consignment and supplier_id is null) as consignment_without_supplier,
  count(*) filter (where archived_at is null) as active,
  count(*) filter (where sku is null or btrim(sku) = '') as missing_sku
from public.products;

select count(*) as duplicate_active_sku_groups from (
  select lower(btrim(sku)) from public.products
  where archived_at is null and nullif(btrim(sku), '') is not null
  group by 1 having count(*) > 1
) d;

-- Sales and historical snapshots
select count(*) as invalid_lines
from public.sales_order_items
where quantity <= 0 or unit_price_usd < 0 or unit_price_syp < 0;

select s.status, i.quantity = 0 as zero_quantity, count(*) as lines
from public.sales_order_items i join public.sales_orders s on s.id = i.so_id
where i.quantity <= 0 group by 1, 2;

select count(*) as mismatched_orders from (
  select s.id from public.sales_orders s
  join public.sales_order_items i on i.so_id = s.id
  group by s.id, s.total_usd, s.total_syp
  having abs(s.total_usd - sum(coalesce(i.line_total_usd, i.unit_price_usd * i.quantity))) > 0.02
     or abs(s.total_syp - sum(coalesce(i.line_total_syp, i.unit_price_syp * i.quantity))) > 1
) x;

select snapshot_source, count(*) as lines,
  count(*) filter (where unit_cost_usd_snapshot is null) as missing_cost_usd,
  count(*) filter (where unit_cost_syp_snapshot is null) as missing_cost_syp
from public.sales_order_items group by snapshot_source;

-- Returns: inspect cancelled orders before interpreting quantities.
select s.status, i.quantity as sold_quantity, sum(r.quantity) as returned_quantity,
  count(*) as returns
from public.returns r
join public.sales_order_items i on (
  r.sales_order_item_id = i.id or
  (r.sales_order_item_id is null and r.so_id = i.so_id and r.product_id = i.product_id)
)
join public.sales_orders s on s.id = i.so_id
group by s.status, i.id, i.quantity;

select count(*) as missing_direct_links from public.returns where sales_order_item_id is null;

-- Purchases
select count(*) as invalid_lines from public.purchase_order_items
where quantity <= 0 or unit_price_usd < 0 or unit_price_syp < 0;

select count(*) as mismatched_orders from (
  select p.id from public.purchase_orders p
  join public.purchase_order_items i on i.po_id = p.id
  group by p.id, p.total_usd, p.total_syp
  having abs(p.total_usd - sum(i.line_total_usd)) > 0.02
     or abs(p.total_syp - sum(i.line_total_syp)) > 1
) x;

select count(*) as orders_without_lines from public.purchase_orders p
where not exists (select 1 from public.purchase_order_items i where i.po_id = p.id);

-- Access metadata
select count(*) as public_tables, count(*) filter (where not c.relrowsecurity) as rls_disabled
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p');

select has_column_privilege('authenticated', 'public.products', 'quantity', 'UPDATE') as direct_stock_update,
  has_function_privilege('anon', 'public.complete_sale_v2(uuid,jsonb,text)', 'EXECUTE') as anon_sale_execute;

select p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
  p.prosecdef as security_definer,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('complete_sale', 'complete_sale_v2', 'adjust_stock', 'has_app_role', 'get_operation_status')
order by p.proname, arguments;
