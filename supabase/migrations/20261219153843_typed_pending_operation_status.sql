-- Status lookups are scoped to the signed-in actor and the operation type.
-- Keep the one-argument function available for existing clients.
CREATE OR REPLACE FUNCTION public.get_operation_status(p_operation_id uuid,p_operation_type text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_result jsonb; v_quantity integer;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager','cashier']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_operation_id IS NULL OR p_operation_type IS NULL OR p_operation_type NOT IN
    ('sale','sales_return','purchase_invoice','purchase_return','purchase_return_void',
     'stock_adjustment','consignment_settlement') THEN RAISE EXCEPTION 'Invalid operation type'; END IF;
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
END;
$$;
REVOKE ALL ON FUNCTION public.get_operation_status(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_operation_status(uuid,text) TO authenticated;
