-- Preserve unknown historical refunds and movements as NULL.
ALTER TABLE public.returns
  ADD COLUMN refund_usd numeric(12,2),
  ADD COLUMN refund_syp numeric(12,2);
ALTER TABLE public.inventory_movements
  ADD COLUMN source_type text,
  ADD COLUMN source_id uuid,
  ADD COLUMN source_line_id uuid,
  ADD CONSTRAINT inventory_movement_source_complete CHECK (
    (source_type IS NULL AND source_id IS NULL AND source_line_id IS NULL) OR
    (source_type IS NOT NULL AND source_type IN ('sale','sales_return') AND source_id IS NOT NULL AND source_line_id IS NOT NULL)
  );
CREATE UNIQUE INDEX inventory_movements_source_line_idx
  ON public.inventory_movements(source_type,source_id,source_line_id)
  WHERE source_type IS NOT NULL;

CREATE OR REPLACE FUNCTION public.complete_sale(
  p_total_usd numeric, p_total_syp numeric, p_items jsonb, p_payment_method text DEFAULT 'cash'
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order_id uuid; v_line_id uuid; v_item record; v_product public.products%ROWTYPE;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager','cashier']) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items)<>'array' THEN RAISE EXCEPTION 'Invalid sale request'; END IF;
  IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 500
    OR p_total_usd IS NULL OR p_total_syp IS NULL OR p_total_usd<0 OR p_total_syp<0
    OR p_total_usd::text IN ('NaN','Infinity','-Infinity')
    OR p_total_syp::text IN ('NaN','Infinity','-Infinity')
    OR p_payment_method IS DISTINCT FROM 'cash' THEN RAISE EXCEPTION 'Invalid sale request'; END IF;
  INSERT INTO public.sales_orders(total_usd,total_syp,payment_method,status,created_by)
    VALUES(0,0,'cash','completed',auth.uid()) RETURNING id INTO v_order_id;
  FOR v_item IN SELECT * FROM jsonb_to_recordset(p_items) AS x(
    product_id uuid,quantity integer,unit_price_usd numeric,unit_price_syp numeric
  ) ORDER BY product_id LOOP
    IF v_item.product_id IS NULL OR v_item.quantity IS NULL OR v_item.quantity<=0
      OR v_item.unit_price_usd IS NULL OR v_item.unit_price_syp IS NULL
      OR v_item.unit_price_usd<0 OR v_item.unit_price_syp<0
      OR v_item.unit_price_usd::text IN ('NaN','Infinity','-Infinity')
      OR v_item.unit_price_syp::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'Invalid sale line'; END IF;
    SELECT * INTO v_product FROM public.products WHERE id=v_item.product_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
    IF v_product.quantity<v_item.quantity THEN RAISE EXCEPTION 'Insufficient stock'; END IF;
    INSERT INTO public.sales_order_items(so_id,product_id,quantity,unit_price_usd,unit_price_syp)
      VALUES(v_order_id,v_item.product_id,v_item.quantity,v_item.unit_price_usd,v_item.unit_price_syp)
      RETURNING id INTO v_line_id;
    UPDATE public.products SET quantity=quantity-v_item.quantity WHERE id=v_item.product_id;
    INSERT INTO public.inventory_movements(product_id,quantity_delta,reason,created_by,result_quantity,
      source_type,source_id,source_line_id)
    VALUES(v_item.product_id,-v_item.quantity,'Sale',auth.uid(),v_product.quantity-v_item.quantity,
      'sale',v_order_id,v_line_id);
  END LOOP;
  UPDATE public.sales_orders SET
    total_usd=(SELECT coalesce(sum(line_total_usd),0) FROM public.sales_order_items WHERE so_id=v_order_id),
    total_syp=(SELECT coalesce(sum(line_total_syp),0) FROM public.sales_order_items WHERE so_id=v_order_id)
  WHERE id=v_order_id;
  RETURN jsonb_build_object('success',true,'order_id',v_order_id);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('success',false,'error',SQLERRM);
END $$;

CREATE OR REPLACE FUNCTION public.create_return(p_so_id uuid,p_reason text,p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_item record; v_order record; v_line public.sales_order_items%ROWTYPE;
  v_return_id uuid; v_usd numeric; v_syp numeric; v_quantity integer;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager','cashier']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_so_id IS NULL OR p_items IS NULL OR jsonb_typeof(p_items)<>'array'
    OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid return request'; END IF;
  SELECT id,status INTO v_order FROM public.sales_orders WHERE id=p_so_id FOR UPDATE;
  IF NOT FOUND OR v_order.status='cancelled' THEN RAISE EXCEPTION 'Sales order is missing or cancelled'; END IF;
  -- All stock-changing operations acquire product locks in ascending ID order.
  PERFORM p.id FROM public.products p WHERE p.id IN (
    SELECT i.product_id FROM public.sales_order_items i
    JOIN jsonb_to_recordset(p_items) AS x(item_id uuid) ON x.item_id=i.id
    WHERE i.so_id=p_so_id
  ) ORDER BY p.id FOR UPDATE;
  FOR v_item IN SELECT * FROM jsonb_to_recordset(p_items) AS x(item_id uuid,product_id uuid,quantity integer)
  LOOP
    IF v_item.item_id IS NULL OR v_item.product_id IS NULL OR v_item.quantity IS NULL OR v_item.quantity<=0
      THEN RAISE EXCEPTION 'Invalid return line'; END IF;
    SELECT * INTO v_line FROM public.sales_order_items
      WHERE id=v_item.item_id AND so_id=p_so_id FOR UPDATE;
    IF NOT FOUND OR v_line.product_id IS DISTINCT FROM v_item.product_id THEN
      RAISE EXCEPTION 'Return line does not belong to this sales order';
    END IF;
    IF v_item.quantity>v_line.quantity THEN RAISE EXCEPTION 'Return quantity exceeds the unreturned quantity'; END IF;
    -- Refund the difference between stored line totals so partial returns telescope.
    v_usd:=v_line.line_total_usd-round((v_line.quantity-v_item.quantity)*v_line.unit_price_usd,2);
    v_syp:=v_line.line_total_syp-round((v_line.quantity-v_item.quantity)*v_line.unit_price_syp,2);
    UPDATE public.products SET quantity=quantity+v_item.quantity WHERE id=v_line.product_id
      RETURNING quantity INTO v_quantity;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product for return line no longer exists'; END IF;
    INSERT INTO public.returns(sales_order_item_id,so_id,product_id,quantity,unit_price_usd,unit_price_syp,
      reason,refund_usd,refund_syp)
    VALUES(v_line.id,p_so_id,v_line.product_id,v_item.quantity,v_line.unit_price_usd,v_line.unit_price_syp,
      coalesce(p_reason,''),v_usd,v_syp) RETURNING id INTO v_return_id;
    UPDATE public.sales_order_items SET quantity=quantity-v_item.quantity WHERE id=v_line.id;
    INSERT INTO public.inventory_movements(product_id,quantity_delta,reason,created_by,result_quantity,
      source_type,source_id,source_line_id)
    VALUES(v_line.product_id,v_item.quantity,'Customer return',auth.uid(),v_quantity,
      'sales_return',v_return_id,v_line.id);
  END LOOP;
  UPDATE public.sales_orders SET
    total_usd=(SELECT coalesce(sum(line_total_usd),0) FROM public.sales_order_items WHERE so_id=p_so_id),
    total_syp=(SELECT coalesce(sum(line_total_syp),0) FROM public.sales_order_items WHERE so_id=p_so_id),
    status=CASE WHEN EXISTS (SELECT 1 FROM public.sales_order_items WHERE so_id=p_so_id AND quantity>0)
      THEN status ELSE 'cancelled' END
  WHERE id=p_so_id;
  RETURN jsonb_build_object('success',true);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('success',false,'error',SQLERRM);
END $$;

-- Report profit using the same rounded revenue as the stored sale lines.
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
      i.unit_cost_usd_snapshot,i.snapshot_source,o.business_date,o.id AS order_id,i.id AS item_id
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


