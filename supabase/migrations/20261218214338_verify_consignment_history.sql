-- Historical costs and suppliers must be established from sale-time evidence.
-- No historical rows are backfilled from the current catalog.
CREATE OR REPLACE FUNCTION public.create_consignment_settlement(
  p_operation_id uuid,p_supplier_id uuid,p_sales_item_ids uuid[]
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_payload jsonb; v_existing public.business_operations%ROWTYPE; v_result jsonb;
  v_settlement_id uuid; v_supplier_name text; v_total_usd numeric:=0; v_total_syp numeric:=0;
  v_item record; v_pending record;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_operation_id IS NULL OR p_supplier_id IS NULL OR p_sales_item_ids IS NULL THEN
    RAISE EXCEPTION 'Invalid settlement request';
  END IF;
  v_payload:=jsonb_build_object('supplier_id',p_supplier_id,'sales_item_ids',to_jsonb(p_sales_item_ids));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text,0));
  SELECT * INTO v_existing FROM public.business_operations WHERE operation_id=p_operation_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing.actor_id IS DISTINCT FROM auth.uid() OR v_existing.operation_type<>'consignment_settlement'
      OR v_existing.payload IS DISTINCT FROM v_payload THEN
      RETURN jsonb_build_object('success',false,'error','Operation ID conflict');
    END IF;
    RETURN v_existing.result;
  END IF;
  IF cardinality(p_sales_item_ids)=0 AND NOT EXISTS (
    SELECT 1 FROM public.consignment_settlement_adjustments WHERE supplier_id=p_supplier_id AND settlement_id IS NULL
  ) THEN RAISE EXCEPTION 'Invalid settlement request'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_sales_item_ids) x GROUP BY x HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Duplicate sales item in settlement';
  END IF;
  SELECT name INTO v_supplier_name FROM public.suppliers WHERE id=p_supplier_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Supplier not found'; END IF;
  FOR v_item IN
    SELECT i.* FROM public.sales_order_items i WHERE i.id=ANY(p_sales_item_ids) ORDER BY i.id FOR UPDATE
  LOOP
    IF v_item.quantity<=0 OR v_item.is_settled OR v_item.is_consignment_snapshot IS DISTINCT FROM true
      OR v_item.snapshot_source IS DISTINCT FROM 'sale_transaction'
      OR v_item.supplier_id_snapshot IS DISTINCT FROM p_supplier_id
      OR v_item.unit_cost_usd_snapshot IS NULL OR v_item.unit_cost_syp_snapshot IS NULL
      OR v_item.unit_cost_usd_snapshot<0 OR v_item.unit_cost_syp_snapshot<0
      OR v_item.unit_cost_usd_snapshot::text IN ('NaN','Infinity','-Infinity')
      OR v_item.unit_cost_syp_snapshot::text IN ('NaN','Infinity','-Infinity') THEN
      RAISE EXCEPTION 'Unverified or already settled consignment line; reconcile with store records';
    END IF;
    v_total_usd:=v_total_usd+v_item.quantity*v_item.unit_cost_usd_snapshot;
    v_total_syp:=v_total_syp+v_item.quantity*v_item.unit_cost_syp_snapshot;
  END LOOP;
  IF (SELECT count(*) FROM public.sales_order_items WHERE id=ANY(p_sales_item_ids))<>cardinality(p_sales_item_ids) THEN
    RAISE EXCEPTION 'A settlement line was not found';
  END IF;
  FOR v_pending IN SELECT * FROM public.consignment_settlement_adjustments
    WHERE supplier_id=p_supplier_id AND settlement_id IS NULL ORDER BY id FOR UPDATE
  LOOP
    IF v_pending.source IS DISTINCT FROM 'return_after_settlement'
      OR v_pending.unit_cost_usd_snapshot IS NULL OR v_pending.unit_cost_syp_snapshot IS NULL
      OR v_pending.amount_usd IS NULL OR v_pending.amount_syp IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM public.sales_order_items i WHERE i.id=v_pending.sales_order_item_id
          AND i.snapshot_source='sale_transaction' AND i.is_consignment_snapshot IS TRUE
          AND i.supplier_id_snapshot=p_supplier_id
          AND i.unit_cost_usd_snapshot=v_pending.unit_cost_usd_snapshot
          AND i.unit_cost_syp_snapshot=v_pending.unit_cost_syp_snapshot
          AND i.unit_cost_usd_snapshot>=0 AND i.unit_cost_syp_snapshot>=0
          AND i.unit_cost_usd_snapshot::text NOT IN ('NaN','Infinity','-Infinity')
          AND i.unit_cost_syp_snapshot::text NOT IN ('NaN','Infinity','-Infinity')
          AND v_pending.amount_usd=round(v_pending.quantity_delta*i.unit_cost_usd_snapshot,2)
          AND v_pending.amount_syp=round(v_pending.quantity_delta*i.unit_cost_syp_snapshot,0)
      ) THEN
      RAISE EXCEPTION 'Unverified consignment return must be reconciled before settlement';
    END IF;
    v_total_usd:=v_total_usd+v_pending.amount_usd;
    v_total_syp:=v_total_syp+v_pending.amount_syp;
  END LOOP;
  v_total_usd:=round(v_total_usd,2); v_total_syp:=round(v_total_syp,0);
  INSERT INTO public.consignment_settlements(supplier_id,supplier_name_snapshot,total_cost_usd,
    total_cost_syp,status,has_legacy_cost,created_by)
  VALUES(p_supplier_id,v_supplier_name,v_total_usd,v_total_syp,'settled',false,auth.uid())
  RETURNING id INTO v_settlement_id;
  INSERT INTO public.consignment_settlement_items(settlement_id,sales_order_item_id,
    product_name_snapshot,supplier_id_snapshot,quantity,unit_cost_usd_snapshot,
    unit_cost_syp_snapshot,line_total_usd,line_total_syp,source)
  SELECT v_settlement_id,i.id,coalesce(i.product_name_snapshot,'Unknown product'),i.supplier_id_snapshot,
    i.quantity,i.unit_cost_usd_snapshot,i.unit_cost_syp_snapshot,
    round(i.quantity*i.unit_cost_usd_snapshot,2),round(i.quantity*i.unit_cost_syp_snapshot,0),'sale_snapshot'
  FROM public.sales_order_items i WHERE i.id=ANY(p_sales_item_ids);
  UPDATE public.sales_order_items SET is_settled=true,settled_at=now(),settled_by=auth.uid()
  WHERE id=ANY(p_sales_item_ids);
  UPDATE public.consignment_settlement_adjustments SET settlement_id=v_settlement_id
  WHERE supplier_id=p_supplier_id AND settlement_id IS NULL;
  v_result:=jsonb_build_object('success',true,'settlement_id',v_settlement_id,
    'total_cost_usd',v_total_usd,'total_cost_syp',v_total_syp,'has_legacy_cost',false);
  INSERT INTO public.business_operations(operation_id,operation_type,actor_id,payload,result)
  VALUES(p_operation_id,'consignment_settlement',auth.uid(),v_payload,v_result);
  RETURN v_result;
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;

-- Preserve the exact sale line for future returns, including duplicate products.
-- Existing returns remain unlinked until supported by store records.
ALTER TABLE public.returns ADD COLUMN IF NOT EXISTS sales_order_item_id uuid
  REFERENCES public.sales_order_items(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS returns_sales_order_item_idx ON public.returns(sales_order_item_id);

CREATE OR REPLACE FUNCTION public.record_settled_consignment_return()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_item public.sales_order_items%ROWTYPE; v_verified boolean;
BEGIN
  IF NEW.sales_order_item_id IS NOT NULL THEN
    SELECT * INTO v_item FROM public.sales_order_items WHERE id=NEW.sales_order_item_id
      AND so_id=NEW.so_id AND product_id=NEW.product_id FOR UPDATE;
  ELSE
    -- Legacy direct inserts can be linked only when the product identifies one line.
    SELECT * INTO v_item FROM public.sales_order_items WHERE so_id=NEW.so_id AND product_id=NEW.product_id
      AND (SELECT count(*) FROM public.sales_order_items i
        WHERE i.so_id=NEW.so_id AND i.product_id=NEW.product_id)=1 FOR UPDATE;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return must identify a unique sales order line'; END IF;
  IF FOUND AND v_item.is_settled THEN
    v_verified:=v_item.snapshot_source='sale_transaction' AND v_item.is_consignment_snapshot IS TRUE
      AND v_item.supplier_id_snapshot IS NOT NULL AND v_item.unit_cost_usd_snapshot IS NOT NULL
      AND v_item.unit_cost_syp_snapshot IS NOT NULL
      AND v_item.unit_cost_usd_snapshot>=0 AND v_item.unit_cost_syp_snapshot>=0
      AND v_item.unit_cost_usd_snapshot::text NOT IN ('NaN','Infinity','-Infinity')
      AND v_item.unit_cost_syp_snapshot::text NOT IN ('NaN','Infinity','-Infinity');
    INSERT INTO public.consignment_settlement_adjustments(
      sales_order_item_id,return_id,supplier_id,supplier_name_snapshot,product_name_snapshot,
      quantity_delta,unit_cost_usd_snapshot,unit_cost_syp_snapshot,amount_usd,amount_syp,source,created_by)
    VALUES(v_item.id,NEW.id,CASE WHEN v_verified THEN v_item.supplier_id_snapshot END,
      CASE WHEN v_verified THEN v_item.supplier_name_snapshot END,coalesce(v_item.product_name_snapshot,'Unknown product'),
      -NEW.quantity,CASE WHEN v_verified THEN v_item.unit_cost_usd_snapshot END,
      CASE WHEN v_verified THEN v_item.unit_cost_syp_snapshot END,
      CASE WHEN v_verified THEN -round(NEW.quantity*v_item.unit_cost_usd_snapshot,2) END,
      CASE WHEN v_verified THEN -round(NEW.quantity*v_item.unit_cost_syp_snapshot,0) END,
      CASE WHEN v_verified THEN 'return_after_settlement' ELSE 'legacy_unverified' END,auth.uid());
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.create_consignment_settlement(uuid,uuid,uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_consignment_settlement(uuid,uuid,uuid[]) TO authenticated;

-- Profit coverage includes verified sale-time costs only.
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
      COALESCE(sum(quantity*(unit_price_usd-unit_cost_usd_snapshot))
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
      COALESCE(sum(quantity*(unit_price_usd-unit_cost_usd_snapshot))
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


-- Link returns to the exact sale line before the credit trigger runs.
CREATE OR REPLACE FUNCTION public.create_return(p_so_id uuid, p_reason text, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item record;
  v_order record;
  v_order_item record;
  v_returned_usd numeric := 0;
  v_returned_syp numeric := 0;
  v_active_count integer;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin', 'manager', 'cashier']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_so_id IS NULL OR p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Invalid return request';
  END IF;

  SELECT id, status, total_usd, total_syp INTO v_order
  FROM public.sales_orders WHERE id = p_so_id FOR UPDATE;
  IF NOT FOUND OR v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'Sales order is missing or cancelled';
  END IF;

  FOR v_item IN
    SELECT * FROM jsonb_to_recordset(p_items) AS x(item_id uuid, product_id uuid, quantity integer)
  LOOP
    IF v_item.item_id IS NULL OR v_item.product_id IS NULL
       OR v_item.quantity IS NULL OR v_item.quantity <= 0 THEN
      RAISE EXCEPTION 'Invalid return line';
    END IF;

    SELECT id, product_id, quantity, unit_price_usd, unit_price_syp
    INTO v_order_item
    FROM public.sales_order_items
    WHERE id = v_item.item_id AND so_id = p_so_id
    FOR UPDATE;
    IF NOT FOUND OR v_order_item.product_id IS DISTINCT FROM v_item.product_id THEN
      RAISE EXCEPTION 'Return line does not belong to this sales order';
    END IF;
    IF v_item.quantity > v_order_item.quantity THEN
      RAISE EXCEPTION 'Return quantity exceeds the unreturned quantity';
    END IF;

    UPDATE public.products SET quantity = quantity + v_item.quantity
    WHERE id = v_order_item.product_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product for return line no longer exists';
    END IF;

    INSERT INTO public.returns (sales_order_item_id, so_id, product_id, quantity, unit_price_usd, unit_price_syp, reason)
    VALUES (v_order_item.id, p_so_id, v_order_item.product_id, v_item.quantity, v_order_item.unit_price_usd,
            v_order_item.unit_price_syp, COALESCE(p_reason, ''));
    UPDATE public.sales_order_items SET quantity = quantity - v_item.quantity
    WHERE id = v_order_item.id;

    v_returned_usd := v_returned_usd + v_order_item.unit_price_usd * v_item.quantity;
    v_returned_syp := v_returned_syp + v_order_item.unit_price_syp * v_item.quantity;
  END LOOP;

  UPDATE public.sales_orders
  SET total_usd = GREATEST(0, v_order.total_usd - v_returned_usd),
      total_syp = GREATEST(0, v_order.total_syp - v_returned_syp)
  WHERE id = p_so_id;

  SELECT COUNT(*) INTO v_active_count FROM public.sales_order_items
  WHERE so_id = p_so_id AND quantity > 0;
  IF v_active_count = 0 THEN
    UPDATE public.sales_orders SET status = 'cancelled', total_usd = 0, total_syp = 0
    WHERE id = p_so_id;
  END IF;

  RETURN jsonb_build_object('success', true);
EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

