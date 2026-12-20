-- Catalog writes may change metadata and prices. Stock changes go through
-- transactional RPCs, which lock the product and record the movement.
REVOKE UPDATE ON TABLE public.products FROM PUBLIC, anon, authenticated;
REVOKE UPDATE (id,name,sku,image_url,category_id,price_usd,price_syp,cost_usd,cost_syp,
  quantity,is_consignment,supplier_id,created_at,updated_at,archived_at)
  ON TABLE public.products FROM PUBLIC, anon, authenticated;
GRANT UPDATE (name,sku,image_url,category_id,price_usd,price_syp,cost_usd,cost_syp,
  is_consignment,supplier_id,archived_at) ON TABLE public.products TO authenticated;

-- Keep the receipt RPC used by purchase documents and older clients compatible.
-- Its legacy signature has no reason parameter, so record the source explicitly.
CREATE OR REPLACE FUNCTION public.receive_stock(
  p_product_id uuid, p_quantity integer, p_unit_cost_usd numeric, p_unit_cost_syp numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_product public.products%ROWTYPE;
  v_total_qty integer;
  v_new_cost_usd numeric;
  v_new_cost_syp numeric;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_quantity IS NULL OR p_quantity=0 THEN RAISE EXCEPTION 'Quantity must be non-zero'; END IF;
  SELECT * INTO v_product FROM public.products WHERE id=p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
  IF v_product.quantity+p_quantity<0 THEN RAISE EXCEPTION 'Insufficient stock'; END IF;
  v_total_qty:=v_product.quantity+p_quantity;
  IF p_quantity>0 AND (p_unit_cost_usd>0 OR p_unit_cost_syp>0) AND v_total_qty>0 THEN
    v_new_cost_usd:=(coalesce(v_product.cost_usd,0)*greatest(0,v_product.quantity)
      +coalesce(p_unit_cost_usd,0)*p_quantity)/v_total_qty;
    v_new_cost_syp:=(coalesce(v_product.cost_syp,0)*greatest(0,v_product.quantity
      )+coalesce(p_unit_cost_syp,0)*p_quantity)/v_total_qty;
  ELSE
    v_new_cost_usd:=coalesce(v_product.cost_usd,0);
    v_new_cost_syp:=coalesce(v_product.cost_syp,0);
  END IF;
  UPDATE public.products SET quantity=v_total_qty,cost_usd=round(v_new_cost_usd,2),
    cost_syp=round(v_new_cost_syp,0) WHERE id=p_product_id;
  INSERT INTO public.inventory_movements(product_id,quantity_delta,reason,created_by,result_quantity)
  VALUES(p_product_id,p_quantity,CASE WHEN p_quantity>0 THEN 'Stock receipt via receive_stock'
    ELSE 'Stock deduction via receive_stock' END,auth.uid(),v_total_qty);
  RETURN jsonb_build_object('success',true);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;
REVOKE ALL ON FUNCTION public.receive_stock(uuid,integer,numeric,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.receive_stock(uuid,integer,numeric,numeric) TO authenticated,service_role;
