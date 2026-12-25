-- Historical report margins and return-date activity.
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
      i.unit_cost_usd_snapshot,i.unit_cost_syp_snapshot,i.snapshot_source,o.business_date,o.id AS order_id,i.id AS item_id
    FROM public.sales_order_items i
    JOIN period_orders o ON o.id=i.so_id
  ),
  profit_totals AS (
    SELECT COALESCE(sum(quantity),0)::numeric AS total_quantity,
      COALESCE(sum(quantity) FILTER (WHERE snapshot_source='sale_transaction' AND unit_cost_usd_snapshot IS NOT NULL AND unit_cost_usd_snapshot>=0 AND unit_cost_usd_snapshot::text NOT IN ('NaN','Infinity','-Infinity')),0)::numeric AS covered_quantity,
      COALESCE(sum(line_total_usd-round(quantity*unit_cost_usd_snapshot,2))
        FILTER (WHERE snapshot_source='sale_transaction' AND unit_cost_usd_snapshot IS NOT NULL AND unit_cost_usd_snapshot>=0 AND unit_cost_usd_snapshot::text NOT IN ('NaN','Infinity','-Infinity')),0) AS profit_usd
    FROM period_items
  ),
  syp_totals AS (
    SELECT sum(line_total_syp-round(quantity*unit_cost_syp_snapshot,0)) AS profit_syp,
      COALESCE(sum(quantity),0)::numeric AS covered
    FROM period_items
    WHERE snapshot_source='sale_transaction' AND unit_cost_syp_snapshot IS NOT NULL
      AND unit_cost_syp_snapshot>=0 AND unit_cost_syp_snapshot::text NOT IN ('NaN','Infinity','-Infinity')
  ),
  return_activity AS (
    SELECT count(*)::integer AS line_count,
      count(*) FILTER (WHERE refund_usd IS NULL OR refund_syp IS NULL)::integer AS unknown_count,
      sum(refund_usd) AS refund_usd,sum(refund_syp) AS refund_syp
    FROM public.returns
    WHERE (created_at AT TIME ZONE 'Asia/Damascus')::date BETWEEN p_start_date AND p_end_date
  ),
  product_totals AS (
    SELECT COALESCE(product_id::text,
      'legacy:'||COALESCE(product_name_snapshot,'Unknown product')||':'||COALESCE(product_sku_snapshot,'')) AS product_id,
      (array_agg(COALESCE(product_name_snapshot,'Unknown product')
        ORDER BY business_date DESC,order_id DESC,item_id DESC))[1] AS product_name,
      (array_agg(product_sku_snapshot
        ORDER BY business_date DESC,order_id DESC,item_id DESC))[1] AS sku,
      sum(quantity)::bigint AS quantity_sold,
      sum(line_total_syp-round(quantity*unit_cost_syp_snapshot,0))
        FILTER (WHERE snapshot_source='sale_transaction' AND unit_cost_syp_snapshot IS NOT NULL
          AND unit_cost_syp_snapshot>=0 AND unit_cost_syp_snapshot::text NOT IN ('NaN','Infinity','-Infinity')) AS profit_syp,
      COALESCE(sum(quantity) FILTER (WHERE snapshot_source='sale_transaction' AND unit_cost_syp_snapshot IS NOT NULL
        AND unit_cost_syp_snapshot>=0 AND unit_cost_syp_snapshot::text NOT IN ('NaN','Infinity','-Infinity')),0)::numeric AS syp_covered,
      COALESCE(sum(line_total_usd),0) AS total_usd,
      COALESCE(sum(line_total_syp),0) AS total_syp,
      COALESCE(sum(line_total_usd-round(quantity*unit_cost_usd_snapshot,2))
        FILTER (WHERE snapshot_source='sale_transaction' AND unit_cost_usd_snapshot IS NOT NULL AND unit_cost_usd_snapshot>=0 AND unit_cost_usd_snapshot::text NOT IN ('NaN','Infinity','-Infinity')),0) AS profit_usd,
      COALESCE(sum(quantity) FILTER (WHERE snapshot_source='sale_transaction' AND unit_cost_usd_snapshot IS NOT NULL AND unit_cost_usd_snapshot>=0 AND unit_cost_usd_snapshot::text NOT IN ('NaN','Infinity','-Infinity')),0)::numeric AS covered_quantity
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
      'profit_syp',syp_totals.profit_syp,
      'syp_coverage_ratio',CASE WHEN profit_totals.total_quantity=0 THEN 1 ELSE syp_totals.covered/profit_totals.total_quantity END,
      'cost_coverage_ratio',CASE WHEN profit_totals.total_quantity=0 THEN 1
        ELSE profit_totals.covered_quantity/profit_totals.total_quantity END),
    'return_activity',jsonb_build_object('line_count',return_activity.line_count,
      'unknown_count',return_activity.unknown_count,'refund_usd',return_activity.refund_usd,
      'refund_syp',return_activity.refund_syp),
    'top_products',COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'product_id',product_id,'product_name',product_name,'sku',sku,
        'quantity_sold',quantity_sold,'total_usd',total_usd,'total_syp',total_syp,
        'profit_usd',profit_usd,'profit_syp',profit_syp,
        'syp_coverage_ratio',CASE WHEN quantity_sold=0 THEN 1 ELSE syp_covered/quantity_sold END,
        'profit_coverage_ratio',CASE WHEN quantity_sold=0 THEN 1
          ELSE covered_quantity/quantity_sold END)
        ORDER BY total_usd DESC,product_id)
      FROM product_totals),'[]'::jsonb))
  INTO v_result
  FROM sales_totals CROSS JOIN profit_totals CROSS JOIN syp_totals CROSS JOIN return_activity;

  RETURN v_result;
END;
$$;


