-- Additive release. Deploy the new client before applying the lockdown migration.
SET lock_timeout = '5s';
SET statement_timeout = '45s';

CREATE OR REPLACE FUNCTION public.get_consignment_sale_items_page(
  p_cursor_created_at timestamptz, p_cursor_id uuid, p_limit integer
)
RETURNS SETOF public.sales_order_items
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 500
    OR (p_cursor_created_at IS NULL) <> (p_cursor_id IS NULL) THEN
    RAISE EXCEPTION 'Invalid page cursor or limit';
  END IF;
  RETURN QUERY SELECT i.* FROM public.sales_order_items i
    WHERE (p_cursor_created_at IS NULL OR (i.created_at,i.id) < (p_cursor_created_at,p_cursor_id))
    ORDER BY i.created_at DESC,i.id DESC LIMIT p_limit;
END $$;

ALTER TABLE public.business_operations DROP CONSTRAINT business_operations_operation_type_check;
ALTER TABLE public.business_operations ADD CONSTRAINT business_operations_operation_type_check
  CHECK (operation_type IN ('sale','sales_return','purchase_invoice','purchase_return',
    'purchase_return_void','stock_adjustment','consignment_settlement','purchase_order_cancel'));

CREATE OR REPLACE FUNCTION public.cancel_pending_purchase_order(p_operation_id uuid,p_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_payload jsonb; v_result jsonb; v_status text;
BEGIN
  IF p_order_id IS NULL THEN RAISE EXCEPTION 'Order ID is required'; END IF;
  v_payload:=jsonb_build_object('order_id',p_order_id);
  v_result:=public._purchase_operation_replay(p_operation_id,'purchase_order_cancel',v_payload);
  IF v_result IS NOT NULL THEN RETURN v_result; END IF;
  SELECT status INTO v_status FROM public.purchase_orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND OR v_status IS DISTINCT FROM 'pending' THEN
    RETURN jsonb_build_object('success',false,'error','Only pending purchase orders can be cancelled');
  END IF;
  UPDATE public.purchase_orders SET status='cancelled' WHERE id=p_order_id;
  v_result:=jsonb_build_object('success',true,'order_id',p_order_id);
  INSERT INTO public.business_operations(operation_id,operation_type,actor_id,payload,result)
  VALUES(p_operation_id,'purchase_order_cancel',auth.uid(),v_payload,v_result);
  RETURN v_result;
END $$;

CREATE OR REPLACE FUNCTION public.get_operation_status(p_operation_id uuid,p_operation_type text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_result jsonb; v_quantity integer;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager','cashier']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_operation_id IS NULL OR p_operation_type IS NULL OR p_operation_type NOT IN
    ('sale','sales_return','purchase_invoice','purchase_return','purchase_return_void',
     'stock_adjustment','consignment_settlement','purchase_order_cancel') THEN RAISE EXCEPTION 'Invalid operation type'; END IF;
  IF p_operation_type NOT IN ('sale','sales_return') AND NOT public.has_app_role(ARRAY['admin','manager']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_operation_type='stock_adjustment' THEN
    SELECT result_quantity INTO v_quantity FROM public.inventory_movements
    WHERE operation_id=p_operation_id AND created_by=auth.uid();
    IF NOT FOUND OR v_quantity IS NULL THEN RETURN jsonb_build_object('found',false); END IF;
    RETURN jsonb_build_object('found',true,'result',jsonb_build_object('success',true,'quantity',v_quantity));
  END IF;
  SELECT result INTO v_result FROM public.business_operations
  WHERE operation_id=p_operation_id AND actor_id=auth.uid() AND operation_type=p_operation_type;
  IF NOT FOUND THEN RETURN jsonb_build_object('found',false); END IF;
  RETURN jsonb_build_object('found',true,'result',v_result);
END $$;

REVOKE ALL ON FUNCTION public.get_consignment_sale_items_page(timestamptz,uuid,integer),
  public.cancel_pending_purchase_order(uuid,uuid),public.get_operation_status(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_consignment_sale_items_page(timestamptz,uuid,integer),
  public.cancel_pending_purchase_order(uuid,uuid),public.get_operation_status(uuid,text) TO authenticated;
RESET lock_timeout;
RESET statement_timeout;
