-- Aggregate reports in PostgreSQL and provide stable, keyset-paged sales history.
-- Apply after 202612140003_history_archive_settlements.sql.

CREATE INDEX IF NOT EXISTS sales_orders_business_date_id_page_idx
  ON public.sales_orders (business_date DESC, id DESC);

CREATE OR REPLACE FUNCTION public.get_sales_report(
  p_start_date date,
  p_end_date date,
  p_top_limit integer DEFAULT 10
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_result jsonb;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date
    OR p_top_limit IS NULL OR p_top_limit < 1 OR p_top_limit > 50 THEN
    RAISE EXCEPTION 'Invalid report range';
  END IF;

  WITH period_orders AS MATERIALIZED (
    SELECT id,business_date,total_usd,total_syp
    FROM public.sales_orders
    WHERE status='completed' AND business_date BETWEEN p_start_date AND p_end_date
  ),
  sales_totals AS (
    SELECT COALESCE(sum(total_usd),0) AS total_sales_usd,
      COALESCE(sum(total_syp),0) AS total_sales_syp,
      count(*)::integer AS transaction_count
    FROM period_orders
  ),
  period_items AS MATERIALIZED (
    SELECT i.product_id,i.product_name_snapshot,i.product_sku_snapshot,
      i.quantity,i.unit_price_usd,i.line_total_usd,i.line_total_syp,
      i.unit_cost_usd_snapshot,o.business_date,o.id AS order_id,i.id AS item_id
    FROM public.sales_order_items i
    JOIN period_orders o ON o.id=i.so_id
  ),
  profit_totals AS (
    SELECT COALESCE(sum(quantity),0)::numeric AS total_quantity,
      COALESCE(sum(quantity) FILTER (WHERE unit_cost_usd_snapshot IS NOT NULL),0)::numeric AS covered_quantity,
      COALESCE(sum(quantity*(unit_price_usd-unit_cost_usd_snapshot))
        FILTER (WHERE unit_cost_usd_snapshot IS NOT NULL),0) AS profit_usd
    FROM period_items
  ),
  product_totals AS (
    SELECT COALESCE(product_id::text,
      'legacy:'||COALESCE(product_name_snapshot,'Unknown product')||':'||COALESCE(product_sku_snapshot,'')) AS product_id,
      (array_agg(COALESCE(product_name_snapshot,'Unknown product')
        ORDER BY business_date DESC,order_id DESC,item_id DESC))[1] AS product_name,
      (array_agg(product_sku_snapshot
        ORDER BY business_date DESC,order_id DESC,item_id DESC))[1] AS sku,
      sum(quantity)::bigint AS quantity_sold,
      COALESCE(sum(line_total_usd),0) AS total_usd,
      COALESCE(sum(line_total_syp),0) AS total_syp,
      COALESCE(sum(quantity*(unit_price_usd-unit_cost_usd_snapshot))
        FILTER (WHERE unit_cost_usd_snapshot IS NOT NULL),0) AS profit_usd,
      COALESCE(sum(quantity) FILTER (WHERE unit_cost_usd_snapshot IS NOT NULL),0)::numeric AS covered_quantity
    FROM period_items
    GROUP BY COALESCE(product_id::text,
      'legacy:'||COALESCE(product_name_snapshot,'Unknown product')||':'||COALESCE(product_sku_snapshot,''))
    ORDER BY COALESCE(sum(line_total_usd),0) DESC, product_id
    LIMIT p_top_limit
  )
  SELECT jsonb_build_object(
    'sales_summary',jsonb_build_object(
      'total_sales_usd',sales_totals.total_sales_usd,
      'total_sales_syp',sales_totals.total_sales_syp,
      'transaction_count',sales_totals.transaction_count),
    'profit_summary',jsonb_build_object(
      'profit_usd',profit_totals.profit_usd,
      'cost_coverage_ratio',CASE WHEN profit_totals.total_quantity=0 THEN 1
        ELSE profit_totals.covered_quantity/profit_totals.total_quantity END),
    'top_products',COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'product_id',product_id,'product_name',product_name,'sku',sku,
        'quantity_sold',quantity_sold,'total_usd',total_usd,'total_syp',total_syp,
        'profit_usd',profit_usd,
        'profit_coverage_ratio',CASE WHEN quantity_sold=0 THEN 1
          ELSE covered_quantity/quantity_sold END)
        ORDER BY total_usd DESC,product_id)
      FROM product_totals),'[]'::jsonb))
  INTO v_result
  FROM sales_totals CROSS JOIN profit_totals;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_sales_orders_page(
  p_cursor_date date DEFAULT NULL,
  p_cursor_id uuid DEFAULT NULL,
  p_page_size integer DEFAULT 50
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_items jsonb; v_has_more boolean; v_next_date date; v_next_id uuid;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager','cashier']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_page_size IS NULL OR p_page_size < 1 OR p_page_size > 500
    OR ((p_cursor_date IS NULL) <> (p_cursor_id IS NULL)) THEN
    RAISE EXCEPTION 'Invalid sales page request';
  END IF;

  WITH candidates AS MATERIALIZED (
    SELECT * FROM public.sales_orders
    WHERE p_cursor_date IS NULL
      OR business_date < p_cursor_date
      OR (business_date=p_cursor_date AND id<p_cursor_id)
    ORDER BY business_date DESC,id DESC
    LIMIT p_page_size+1
  ),
  page AS (
    SELECT * FROM candidates ORDER BY business_date DESC,id DESC LIMIT p_page_size
  ),
  metadata AS (
    SELECT count(*)>p_page_size AS has_more FROM candidates
  ),
  last_row AS (
    SELECT business_date,id FROM page ORDER BY business_date ASC,id ASC LIMIT 1
  )
  SELECT
    COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',page.id,'order_date',page.order_date,'business_date',page.business_date,
      'total_usd',page.total_usd,'total_syp',page.total_syp,
      'payment_method',page.payment_method,'status',page.status,'created_at',page.created_at)
      ORDER BY business_date DESC,id DESC) FROM page),'[]'::jsonb),
    metadata.has_more,last_row.business_date,last_row.id
  INTO v_items,v_has_more,v_next_date,v_next_id
  FROM metadata LEFT JOIN last_row ON true;

  RETURN jsonb_build_object(
    'items',v_items,
    'has_more',v_has_more,
    'next_cursor',CASE WHEN v_has_more THEN jsonb_build_object('date',v_next_date,'id',v_next_id) ELSE NULL END);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_available_report_months()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('year',year,'month',month) ORDER BY year DESC,month DESC)
    FROM (
      SELECT DISTINCT extract(year FROM business_date)::integer AS year,
        extract(month FROM business_date)::integer AS month
      FROM public.sales_orders
      WHERE status='completed'
    ) months
  ),'[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.get_sales_report(date,date,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_sales_report(date,date,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.get_sales_orders_page(date,uuid,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_sales_orders_page(date,uuid,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.get_available_report_months() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_available_report_months() TO authenticated;
