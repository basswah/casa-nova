ALTER TABLE public.purchase_returns ADD COLUMN purchase_order_item_id uuid
  REFERENCES public.purchase_order_items(id) ON DELETE RESTRICT;
CREATE INDEX purchase_returns_order_item_idx ON public.purchase_returns(purchase_order_item_id)
  WHERE voided_at IS NULL;

-- Existing unlinked history remains readable. New returns must reference a received line.
REVOKE INSERT, UPDATE, DELETE ON public.purchase_returns FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.create_purchase_return(jsonb),
  public.create_purchase_return_v2(uuid,jsonb) FROM authenticated;

CREATE FUNCTION public.create_linked_purchase_return(p_operation_id uuid,p_return jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_replay jsonb; v_line public.purchase_order_items%ROWTYPE; v_order public.purchase_orders%ROWTYPE;
  v_qty integer; v_returned bigint; v_result jsonb; v_record public.purchase_returns%ROWTYPE;
BEGIN
  v_replay:=public._purchase_operation_replay(p_operation_id,'purchase_return',p_return);
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF p_return IS NULL OR jsonb_typeof(p_return)<>'object' THEN RAISE EXCEPTION 'Invalid purchase return'; END IF;
  SELECT * INTO v_line FROM public.purchase_order_items WHERE id=nullif(p_return->>'purchase_order_item_id','')::uuid;
  IF NOT FOUND OR v_line.product_id IS NULL THEN RAISE EXCEPTION 'Purchase invoice line required'; END IF;
  SELECT * INTO v_order FROM public.purchase_orders WHERE id=v_line.po_id FOR UPDATE;
  IF NOT FOUND OR v_order.status<>'received' THEN RAISE EXCEPTION 'Received purchase invoice required'; END IF;
  SELECT * INTO v_line FROM public.purchase_order_items WHERE id=v_line.id FOR UPDATE;
  v_qty:=(p_return->>'quantity')::integer;
  IF v_qty IS NULL OR v_qty<=0 OR (p_return->>'po_id')::uuid IS DISTINCT FROM v_line.po_id
    OR (p_return->>'product_id')::uuid IS DISTINCT FROM v_line.product_id THEN
    RAISE EXCEPTION 'Invalid purchase return line'; END IF;
  SELECT coalesce(sum(quantity),0) INTO v_returned FROM public.purchase_returns
    WHERE po_id=v_line.po_id AND product_id=v_line.product_id AND voided_at IS NULL
      AND (purchase_order_item_id=v_line.id OR purchase_order_item_id IS NULL);
  IF v_qty>v_line.quantity-v_returned THEN RAISE EXCEPTION 'Return exceeds purchased quantity'; END IF;
  v_result:=public.create_purchase_return(jsonb_build_object('po_id',v_line.po_id,'product_id',v_line.product_id,
    'quantity',v_qty,'unit_price_usd',v_line.unit_price_usd,'unit_price_syp',v_line.unit_price_syp,
    'reason',p_return->>'reason'));
  IF (v_result->>'success')::boolean IS DISTINCT FROM true THEN RETURN v_result; END IF;
  UPDATE public.purchase_returns SET purchase_order_item_id=v_line.id
    WHERE id=(v_result->'purchase_return'->>'id')::uuid RETURNING * INTO v_record;
  IF NOT FOUND THEN RAISE EXCEPTION 'Return record missing'; END IF;
  v_result:=jsonb_build_object('success',true,'purchase_return',to_jsonb(v_record));
  INSERT INTO public.business_operations(operation_id,operation_type,actor_id,payload,result)
    VALUES(p_operation_id,'purchase_return',auth.uid(),p_return,v_result);
  RETURN v_result;
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('success',false,'error',SQLERRM);
END $$;
REVOKE ALL ON FUNCTION public.create_linked_purchase_return(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_linked_purchase_return(uuid,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
