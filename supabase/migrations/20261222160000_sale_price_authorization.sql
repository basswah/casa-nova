-- Keep the old sale endpoint safe for older clients. Discounts use the new endpoint.
ALTER FUNCTION public.complete_sale_v2(uuid,jsonb,text) RENAME TO complete_sale_v2_internal;
REVOKE ALL ON FUNCTION public.complete_sale_v2_internal(uuid,jsonb,text) FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION public.complete_sale(numeric,numeric,jsonb,text) FROM authenticated;

CREATE FUNCTION public.require_positive_sale_price() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.unit_price_usd IS NULL OR NEW.unit_price_syp IS NULL
    OR NEW.unit_price_usd <= 0 OR NEW.unit_price_syp <= 0 THEN
    RAISE EXCEPTION 'Sale unit prices must be positive'; END IF;
  IF EXISTS (SELECT 1 FROM public.products WHERE id=NEW.product_id AND archived_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Product is archived'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.require_positive_sale_price() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER positive_sale_price BEFORE INSERT ON public.sales_order_items
  FOR EACH ROW EXECUTE FUNCTION public.require_positive_sale_price();

CREATE FUNCTION public.complete_sale_v2(p_operation_id uuid,p_items jsonb,p_payment_method text DEFAULT 'cash')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN
    RETURN public.complete_sale_v3(p_operation_id,p_items,0,p_payment_method); END IF;
  RETURN public.complete_sale_v2_internal(p_operation_id,p_items,p_payment_method);
END $$;
REVOKE ALL ON FUNCTION public.complete_sale_v2(uuid,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.complete_sale_v2(uuid,jsonb,text) TO authenticated;

CREATE FUNCTION public.complete_sale_v3(p_operation_id uuid,p_items jsonb,p_discount numeric,p_payment_method text DEFAULT 'cash')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_item record; v_product public.products%ROWTYPE; v_rate numeric; v_priced jsonb;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager','cashier']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 500
    OR p_discount IS NULL OR p_discount<0 OR p_discount>=100
    OR p_discount::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'Invalid sale or discount'; END IF;
  -- Return a previously committed result before checking current catalog prices.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text,0));
  -- Allocate cents by largest remainder, in cart order for ties, matching the client.
  WITH lines AS (
    SELECT (v->>'product_id')::uuid AS id,(v->>'quantity')::integer AS qty, ord,
      (v->>'unit_price_usd')::numeric*(v->>'quantity')::integer*(1-p_discount/100)*100 AS usd,
      (v->>'unit_price_syp')::numeric*(v->>'quantity')::integer*(1-p_discount/100)*100 AS syp
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS a(v,ord)
  ), ranked AS (
    SELECT *, floor(usd) AS u, floor(syp) AS s,
      row_number() OVER (ORDER BY usd-floor(usd) DESC,ord) AS ur,
      row_number() OVER (ORDER BY syp-floor(syp) DESC,ord) AS sr,
      round(sum(usd) OVER ())-sum(floor(usd)) OVER () AS ux,
      round(sum(syp) OVER ())-sum(floor(syp)) OVER () AS sx FROM lines
  )
  SELECT jsonb_agg(jsonb_build_object('product_id',id,'quantity',qty,
    'unit_price_usd',round((u+CASE WHEN ur<=ux THEN 1 ELSE 0 END)/100/qty,6),
    'unit_price_syp',round((s+CASE WHEN sr<=sx THEN 1 ELSE 0 END)/100/qty,6)) ORDER BY ord)
    INTO v_priced FROM ranked;
  IF EXISTS (SELECT 1 FROM public.business_operations WHERE operation_id=p_operation_id) THEN
    RETURN public.complete_sale_v2_internal(p_operation_id,v_priced,p_payment_method);
  END IF;
  SELECT value::numeric INTO v_rate FROM public.settings WHERE key='exchange_rate';
  IF v_rate IS NULL OR v_rate<=0 THEN RAISE EXCEPTION 'Invalid exchange rate'; END IF;
  IF (SELECT count(*)<>count(DISTINCT x.product_id) FROM jsonb_to_recordset(p_items) AS x(product_id uuid)) THEN
    RAISE EXCEPTION 'Duplicate sale product'; END IF;
  FOR v_item IN SELECT * FROM jsonb_to_recordset(p_items) AS x(
    product_id uuid,quantity integer,unit_price_usd numeric,unit_price_syp numeric) ORDER BY product_id LOOP
    IF v_item.product_id IS NULL OR v_item.quantity IS NULL OR v_item.quantity<=0
      OR v_item.unit_price_usd IS NULL OR v_item.unit_price_syp IS NULL
      OR v_item.unit_price_usd<=0 OR v_item.unit_price_syp<=0
      OR v_item.unit_price_usd::text IN ('NaN','Infinity','-Infinity')
      OR v_item.unit_price_syp::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'Invalid sale line'; END IF;
    SELECT * INTO v_product FROM public.products WHERE id=v_item.product_id FOR UPDATE;
    IF NOT FOUND OR v_product.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Product not found or archived'; END IF;
    IF NOT public.has_app_role(ARRAY['admin','manager']) AND
      (v_item.unit_price_usd IS DISTINCT FROM v_product.price_usd OR
       v_item.unit_price_syp IS DISTINCT FROM round(v_product.price_usd*v_rate)) THEN
      RAISE EXCEPTION 'Only managers can change item prices'; END IF;
  END LOOP;
  RETURN public.complete_sale_v2_internal(p_operation_id,v_priced,p_payment_method);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('success',false,'error',SQLERRM);
END $$;
REVOKE ALL ON FUNCTION public.complete_sale_v3(uuid,jsonb,numeric,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.complete_sale_v3(uuid,jsonb,numeric,text) TO authenticated;
NOTIFY pgrst, 'reload schema';
