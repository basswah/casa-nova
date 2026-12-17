-- Retry-safe purchase and stock operations. Keep legacy RPCs for older clients.
ALTER TABLE public.purchase_returns ADD COLUMN IF NOT EXISTS voided_at timestamptz;
ALTER TABLE public.purchase_returns ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES auth.users(id);
ALTER TABLE public.inventory_movements ADD COLUMN IF NOT EXISTS operation_id uuid;
ALTER TABLE public.inventory_movements ADD COLUMN IF NOT EXISTS result_quantity integer;
CREATE UNIQUE INDEX IF NOT EXISTS inventory_movements_operation_id_idx
  ON public.inventory_movements(operation_id) WHERE operation_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public._purchase_operation_replay(p_id uuid,p_type text,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_existing public.business_operations%ROWTYPE;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_id IS NULL THEN RAISE EXCEPTION 'Operation ID is required'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,0));
  SELECT * INTO v_existing FROM public.business_operations WHERE operation_id=p_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_existing.actor_id IS DISTINCT FROM auth.uid() OR v_existing.operation_type<>p_type
     OR v_existing.payload IS DISTINCT FROM p_payload THEN
    RAISE EXCEPTION 'Operation ID conflict';
  END IF;
  RETURN v_existing.result;
END;
$$;
REVOKE ALL ON FUNCTION public._purchase_operation_replay(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.create_purchase_invoice_v2(p_operation_id uuid,p_order jsonb,p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_payload jsonb; v_result jsonb; v_order uuid; v_product uuid; v_item record; v_stock jsonb;
BEGIN
  v_payload:=jsonb_build_object('order',p_order,'items',p_items);
  v_result:=public._purchase_operation_replay(p_operation_id,'purchase_invoice',v_payload);
  IF v_result IS NOT NULL THEN RETURN v_result; END IF;
  IF p_order IS NULL OR jsonb_typeof(p_order)<>'object' OR p_items IS NULL OR jsonb_typeof(p_items)<>'array'
     OR jsonb_array_length(p_items)=0 THEN RAISE EXCEPTION 'Invalid purchase invoice'; END IF;
  -- Acquire existing product locks in a consistent order before processing lines.
  PERFORM p.id FROM public.products p WHERE p.id IN (
    SELECT x.product_id FROM jsonb_to_recordset(p_items) AS x(product_id uuid)
  ) ORDER BY p.id FOR UPDATE;
  INSERT INTO public.purchase_orders(supplier_id,order_date,total_usd,total_syp,status,created_by)
  VALUES((p_order->>'supplier_id')::uuid,(p_order->>'order_date')::date,0,0,'received',auth.uid())
  RETURNING id INTO v_order;
  FOR v_item IN SELECT * FROM jsonb_to_recordset(p_items) AS x(
    product_id uuid,product_name text,create_new boolean,quantity integer,unit_price_usd numeric,unit_price_syp numeric
  ) LOOP
    IF v_item.quantity IS NULL OR v_item.quantity<=0 OR v_item.unit_price_usd IS NULL OR v_item.unit_price_usd<0
       OR v_item.unit_price_syp IS NULL OR v_item.unit_price_syp<0 THEN RAISE EXCEPTION 'Invalid invoice line'; END IF;
    v_product:=v_item.product_id;
    IF v_product IS NULL THEN
      IF v_item.create_new IS DISTINCT FROM true OR length(btrim(coalesce(v_item.product_name,'')))=0 THEN
        RAISE EXCEPTION 'Select a product or explicitly create a new one';
      END IF;
      INSERT INTO public.products(name,quantity,price_usd,price_syp,cost_usd,cost_syp,is_consignment,supplier_id)
      VALUES(btrim(v_item.product_name),0,v_item.unit_price_usd,v_item.unit_price_syp,v_item.unit_price_usd,v_item.unit_price_syp,false,NULL)
      RETURNING id INTO v_product;
    ELSIF NOT EXISTS (SELECT 1 FROM public.products WHERE id=v_product AND archived_at IS NULL) THEN
      RAISE EXCEPTION 'Product not found or archived';
    END IF;
    INSERT INTO public.purchase_order_items(po_id,product_id,quantity,unit_price_usd,unit_price_syp)
    VALUES(v_order,v_product,v_item.quantity,v_item.unit_price_usd,v_item.unit_price_syp);
    v_stock:=public.receive_stock(v_product,v_item.quantity,v_item.unit_price_usd,v_item.unit_price_syp);
    IF (v_stock->>'success')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'Stock receipt failed'; END IF;
  END LOOP;
  UPDATE public.purchase_orders SET
    total_usd=(SELECT coalesce(sum(line_total_usd),0) FROM public.purchase_order_items WHERE po_id=v_order),
    total_syp=(SELECT coalesce(sum(line_total_syp),0) FROM public.purchase_order_items WHERE po_id=v_order)
  WHERE id=v_order;
  v_result:=jsonb_build_object('success',true,'order_id',v_order);
  INSERT INTO public.business_operations(operation_id,operation_type,actor_id,payload,result)
  VALUES(p_operation_id,'purchase_invoice',auth.uid(),v_payload,v_result);
  RETURN v_result;
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_purchase_return_v2(p_operation_id uuid,p_return jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_result jsonb; v_po uuid; v_product uuid; v_quantity integer; v_purchased bigint; v_returned bigint;
BEGIN
  v_result:=public._purchase_operation_replay(p_operation_id,'purchase_return',p_return);
  IF v_result IS NOT NULL THEN RETURN v_result; END IF;
  v_po:=nullif(p_return->>'po_id','')::uuid;
  v_product:=nullif(p_return->>'product_id','')::uuid;
  v_quantity:=(p_return->>'quantity')::integer;
  IF v_product IS NULL OR v_quantity IS NULL OR v_quantity<=0 THEN RAISE EXCEPTION 'Invalid purchase return'; END IF;
  IF v_po IS NOT NULL THEN
    PERFORM id FROM public.purchase_orders WHERE id=v_po FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Purchase order not found'; END IF;
    SELECT coalesce(sum(quantity),0) INTO v_purchased FROM public.purchase_order_items WHERE po_id=v_po AND product_id=v_product;
    SELECT coalesce(sum(quantity),0) INTO v_returned FROM public.purchase_returns
      WHERE po_id=v_po AND product_id=v_product AND voided_at IS NULL;
    IF v_quantity>v_purchased-v_returned THEN RAISE EXCEPTION 'Return exceeds purchased quantity'; END IF;
  END IF;
  v_result:=public.create_purchase_return(p_return);
  IF (v_result->>'success')::boolean IS DISTINCT FROM true THEN RETURN v_result; END IF;
  INSERT INTO public.business_operations(operation_id,operation_type,actor_id,payload,result)
  VALUES(p_operation_id,'purchase_return',auth.uid(),p_return,v_result);
  RETURN v_result;
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.void_purchase_return(p_operation_id uuid,p_return_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_result jsonb; v_return public.purchase_returns%ROWTYPE; v_stock jsonb; v_payload jsonb;
BEGIN
  v_payload:=jsonb_build_object('return_id',p_return_id);
  v_result:=public._purchase_operation_replay(p_operation_id,'purchase_return_void',v_payload);
  IF v_result IS NOT NULL THEN RETURN v_result; END IF;
  SELECT * INTO v_return FROM public.purchase_returns WHERE id=p_return_id FOR UPDATE;
  IF NOT FOUND OR v_return.voided_at IS NOT NULL THEN RAISE EXCEPTION 'Purchase return not found or already voided'; END IF;
  IF v_return.product_id IS NOT NULL THEN
    v_stock:=public.receive_stock(v_return.product_id,v_return.quantity,0,0);
    IF (v_stock->>'success')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'Stock restoration failed'; END IF;
  END IF;
  UPDATE public.purchase_returns SET voided_at=now(),voided_by=auth.uid() WHERE id=p_return_id;
  v_result:=jsonb_build_object('success',true,'return_id',p_return_id);
  INSERT INTO public.business_operations(operation_id,operation_type,actor_id,payload,result)
  VALUES(p_operation_id,'purchase_return_void',auth.uid(),v_payload,v_result);
  RETURN v_result;
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.adjust_stock(p_operation_id uuid,p_product_id uuid,p_delta integer,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_existing public.inventory_movements%ROWTYPE; v_quantity integer;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_operation_id IS NULL OR p_product_id IS NULL OR p_delta IS NULL OR p_delta=0
     OR p_reason IS NULL OR length(btrim(p_reason))=0 THEN RAISE EXCEPTION 'Invalid stock adjustment'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('stock:'||p_operation_id::text,0));
  SELECT * INTO v_existing FROM public.inventory_movements WHERE operation_id=p_operation_id;
  IF FOUND THEN
    IF v_existing.created_by IS DISTINCT FROM auth.uid() OR v_existing.product_id IS DISTINCT FROM p_product_id
       OR v_existing.quantity_delta IS DISTINCT FROM p_delta OR v_existing.reason IS DISTINCT FROM btrim(p_reason) THEN
      RAISE EXCEPTION 'Operation ID conflict';
    END IF;
    RETURN jsonb_build_object('success',true,'quantity',v_existing.result_quantity);
  END IF;
  SELECT quantity INTO v_quantity FROM public.products WHERE id=p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
  IF v_quantity+p_delta<0 THEN RAISE EXCEPTION 'Insufficient stock'; END IF;
  v_quantity:=v_quantity+p_delta;
  UPDATE public.products SET quantity=v_quantity,updated_at=now() WHERE id=p_product_id;
  INSERT INTO public.inventory_movements(product_id,quantity_delta,reason,created_by,operation_id,result_quantity)
  VALUES(p_product_id,p_delta,btrim(p_reason),auth.uid(),p_operation_id,v_quantity);
  RETURN jsonb_build_object('success',true,'quantity',v_quantity);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;

-- Protect voided records from the legacy delete endpoint as well.
CREATE OR REPLACE FUNCTION public.delete_purchase_return(p_return_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_return public.purchase_returns%ROWTYPE; v_stock jsonb;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO v_return FROM public.purchase_returns WHERE id=p_return_id FOR UPDATE;
  IF NOT FOUND OR v_return.voided_at IS NOT NULL THEN RAISE EXCEPTION 'Purchase return not found or already voided'; END IF;
  IF v_return.product_id IS NOT NULL THEN
    v_stock:=public.receive_stock(v_return.product_id,v_return.quantity,0,0);
    IF (v_stock->>'success')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'Stock restoration failed'; END IF;
  END IF;
  UPDATE public.purchase_returns SET voided_at=now(),voided_by=auth.uid() WHERE id=p_return_id;
  RETURN jsonb_build_object('success',true);
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;

REVOKE ALL ON FUNCTION public.create_purchase_invoice_v2(uuid,jsonb,jsonb),
  public.create_purchase_return_v2(uuid,jsonb),public.void_purchase_return(uuid,uuid),
  public.adjust_stock(uuid,uuid,integer,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_purchase_invoice_v2(uuid,jsonb,jsonb),
  public.create_purchase_return_v2(uuid,jsonb),public.void_purchase_return(uuid,uuid),
  public.adjust_stock(uuid,uuid,integer,text) TO authenticated;
