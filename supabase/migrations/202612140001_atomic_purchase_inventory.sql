-- Purchase transactions and audited stock corrections.
-- Apply after the existing role-based-access migrations.

CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id),
  quantity_delta integer NOT NULL CHECK (quantity_delta <> 0),
  reason text NOT NULL CHECK (length(btrim(reason)) > 0),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inventory_movements_manager_read ON public.inventory_movements;
CREATE POLICY inventory_movements_manager_read ON public.inventory_movements
  FOR SELECT TO authenticated USING (public.has_app_role(ARRAY['admin','manager']));
REVOKE ALL ON public.inventory_movements FROM anon, authenticated;
GRANT SELECT ON public.inventory_movements TO authenticated;

CREATE OR REPLACE FUNCTION public.adjust_stock(p_product_id uuid, p_delta integer, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_quantity integer;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_product_id IS NULL OR p_delta IS NULL OR p_delta = 0 OR p_reason IS NULL OR length(btrim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'Invalid stock adjustment';
  END IF;
  SELECT quantity INTO v_quantity FROM public.products WHERE id=p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
  IF v_quantity + p_delta < 0 THEN RAISE EXCEPTION 'Insufficient stock'; END IF;
  UPDATE public.products SET quantity=v_quantity+p_delta,updated_at=now() WHERE id=p_product_id;
  INSERT INTO public.inventory_movements(product_id,quantity_delta,reason,created_by)
  VALUES(p_product_id,p_delta,btrim(p_reason),auth.uid());
  RETURN jsonb_build_object('success',true,'quantity',v_quantity+p_delta);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_purchase_invoice(p_order jsonb,p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order_id uuid;
  v_item record;
  v_product_id uuid;
  v_stock_result jsonb;
  v_name text;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_order IS NULL OR jsonb_typeof(p_order)<>'object' OR p_items IS NULL OR jsonb_typeof(p_items)<>'array'
     OR jsonb_array_length(p_items)=0 THEN RAISE EXCEPTION 'Invalid purchase invoice'; END IF;

  INSERT INTO public.purchase_orders(supplier_id,order_date,total_usd,total_syp,status,created_by)
  VALUES((p_order->>'supplier_id')::uuid,(p_order->>'order_date')::date,0,0,'received',auth.uid())
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_to_recordset(p_items) AS x(
    product_id uuid,product_name text,quantity integer,unit_price_usd numeric,unit_price_syp numeric
  ) LOOP
    IF v_item.quantity IS NULL OR v_item.quantity<=0 OR v_item.unit_price_usd IS NULL OR v_item.unit_price_usd<0
      OR v_item.unit_price_syp IS NULL OR v_item.unit_price_syp<0 THEN RAISE EXCEPTION 'Invalid invoice line'; END IF;

    v_product_id:=v_item.product_id;
    IF v_product_id IS NULL THEN
      v_name:=btrim(COALESCE(v_item.product_name,''));
      IF v_name='' THEN RAISE EXCEPTION 'Product name is required'; END IF;
      SELECT id INTO v_product_id FROM public.products WHERE lower(btrim(name))=lower(v_name) ORDER BY id LIMIT 1 FOR UPDATE;
      IF v_product_id IS NULL THEN
        INSERT INTO public.products(name,quantity,price_usd,price_syp,cost_usd,cost_syp,is_consignment,supplier_id)
        VALUES(v_name,0,v_item.unit_price_usd,v_item.unit_price_syp,v_item.unit_price_usd,v_item.unit_price_syp,false,NULL)
        RETURNING id INTO v_product_id;
      END IF;
    END IF;

    INSERT INTO public.purchase_order_items(po_id,product_id,quantity,unit_price_usd,unit_price_syp)
    VALUES(v_order_id,v_product_id,v_item.quantity,v_item.unit_price_usd,v_item.unit_price_syp);

    v_stock_result:=public.receive_stock(v_product_id,v_item.quantity,v_item.unit_price_usd,v_item.unit_price_syp);
    IF COALESCE((v_stock_result->>'success')::boolean,false)=false THEN
      RAISE EXCEPTION 'Stock receipt failed: %',COALESCE(v_stock_result->>'error','unknown error');
    END IF;
  END LOOP;

  UPDATE public.purchase_orders SET
    total_usd=(SELECT COALESCE(sum(line_total_usd),0) FROM public.purchase_order_items WHERE po_id=v_order_id),
    total_syp=(SELECT COALESCE(sum(line_total_syp),0) FROM public.purchase_order_items WHERE po_id=v_order_id)
  WHERE id=v_order_id;
  RETURN jsonb_build_object('success',true,'order_id',v_order_id);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_purchase_return(p_return jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_return public.purchase_returns%ROWTYPE; v_product_id uuid; v_stock_result jsonb; v_quantity integer;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_return IS NULL OR jsonb_typeof(p_return)<>'object' THEN RAISE EXCEPTION 'Invalid purchase return'; END IF;
  v_product_id:=NULLIF(p_return->>'product_id','')::uuid;
  v_quantity:=(p_return->>'quantity')::integer;
  IF v_quantity IS NULL OR v_quantity<=0 THEN RAISE EXCEPTION 'Invalid return quantity'; END IF;
  IF v_product_id IS NOT NULL THEN
    v_stock_result:=public.receive_stock(v_product_id,-v_quantity,0,0);
    IF COALESCE((v_stock_result->>'success')::boolean,false)=false THEN
      RAISE EXCEPTION 'Stock deduction failed: %',COALESCE(v_stock_result->>'error','unknown error');
    END IF;
  END IF;
  INSERT INTO public.purchase_returns(product_id,po_id,quantity,unit_price_usd,unit_price_syp,reason,created_by)
  VALUES(v_product_id,NULLIF(p_return->>'po_id','')::uuid,v_quantity,
         COALESCE((p_return->>'unit_price_usd')::numeric,0),
         COALESCE((p_return->>'unit_price_syp')::numeric,0),p_return->>'reason',auth.uid())
  RETURNING * INTO v_return;
  RETURN jsonb_build_object('success',true,'purchase_return',to_jsonb(v_return));
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_purchase_return(p_return_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_return public.purchase_returns%ROWTYPE; v_stock_result jsonb;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO v_return FROM public.purchase_returns WHERE id=p_return_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase return not found'; END IF;
  IF v_return.product_id IS NOT NULL THEN
    v_stock_result:=public.receive_stock(v_return.product_id,v_return.quantity,0,0);
    IF COALESCE((v_stock_result->>'success')::boolean,false)=false THEN
      RAISE EXCEPTION 'Stock restoration failed: %',COALESCE(v_stock_result->>'error','unknown error');
    END IF;
  END IF;
  DELETE FROM public.purchase_returns WHERE id=p_return_id;
  RETURN jsonb_build_object('success',true);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_stock(uuid,integer,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.create_purchase_invoice(jsonb,jsonb) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.create_purchase_return(jsonb) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.delete_purchase_return(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.adjust_stock(uuid,integer,text),public.create_purchase_invoice(jsonb,jsonb),
  public.create_purchase_return(jsonb),public.delete_purchase_return(uuid) TO authenticated;
