-- Settle exactly the reviewed lines and credits. New credits remain pending.
CREATE OR REPLACE FUNCTION public.create_reviewed_consignment_settlement(
  p_operation_id uuid,p_supplier_id uuid,p_sales_item_ids uuid[],p_adjustment_ids uuid[],p_expected_usd numeric,p_expected_syp numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_payload jsonb; v_existing public.business_operations%ROWTYPE; v_result jsonb;
  v_settlement_id uuid; v_supplier_name text; v_total_usd numeric:=0; v_total_syp numeric:=0;
  v_item record; v_pending record; v_adjustment_count integer:=0;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_operation_id IS NULL OR p_supplier_id IS NULL OR p_sales_item_ids IS NULL OR p_adjustment_ids IS NULL OR p_expected_usd IS NULL OR p_expected_syp IS NULL THEN
    RAISE EXCEPTION 'Invalid settlement request';
  END IF;
  v_payload:=jsonb_build_object('supplier_id',p_supplier_id,'sales_item_ids',to_jsonb(p_sales_item_ids),'adjustment_ids',to_jsonb(p_adjustment_ids),'expected_usd',p_expected_usd,'expected_syp',p_expected_syp);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text,0));
  SELECT * INTO v_existing FROM public.business_operations WHERE operation_id=p_operation_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing.actor_id IS DISTINCT FROM auth.uid() OR v_existing.operation_type<>'consignment_settlement'
      OR v_existing.payload IS DISTINCT FROM v_payload THEN
      RETURN jsonb_build_object('success',false,'error','Operation ID conflict');
    END IF;
    RETURN v_existing.result;
  END IF;
  IF cardinality(p_sales_item_ids)=0 AND cardinality(p_adjustment_ids)=0 THEN RAISE EXCEPTION 'Invalid settlement request'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_sales_item_ids) x GROUP BY x HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Duplicate sales item in settlement';
  END IF;
  SELECT name INTO v_supplier_name FROM public.suppliers WHERE id=p_supplier_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Supplier not found'; END IF;
  IF ARRAY(SELECT id FROM public.consignment_settlement_adjustments
    WHERE supplier_id=p_supplier_id AND settlement_id IS NULL ORDER BY id)
    IS DISTINCT FROM ARRAY(SELECT x FROM unnest(p_adjustment_ids) x ORDER BY x) THEN
    RAISE EXCEPTION 'Settlement adjustments changed; review again';
  END IF;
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
    v_total_usd:=v_total_usd+round(v_item.quantity*v_item.unit_cost_usd_snapshot,2);
    v_total_syp:=v_total_syp+round(v_item.quantity*v_item.unit_cost_syp_snapshot,0);
  END LOOP;
  IF (SELECT count(*) FROM public.sales_order_items WHERE id=ANY(p_sales_item_ids))<>cardinality(p_sales_item_ids) THEN
    RAISE EXCEPTION 'A settlement line was not found';
  END IF;
  FOR v_pending IN SELECT * FROM public.consignment_settlement_adjustments
    WHERE supplier_id=p_supplier_id AND settlement_id IS NULL AND id=ANY(p_adjustment_ids) ORDER BY id FOR UPDATE
  LOOP
    v_adjustment_count:=v_adjustment_count+1;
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
  IF v_adjustment_count<>cardinality(p_adjustment_ids) THEN
    RAISE EXCEPTION 'Settlement adjustments changed; review again';
  END IF;
  v_total_usd:=round(v_total_usd,2); v_total_syp:=round(v_total_syp,0);
  IF v_total_usd IS DISTINCT FROM p_expected_usd OR v_total_syp IS DISTINCT FROM p_expected_syp THEN
    RAISE EXCEPTION 'Settlement totals changed; review again';
  END IF;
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
  WHERE supplier_id=p_supplier_id AND settlement_id IS NULL AND id=ANY(p_adjustment_ids);
  v_result:=jsonb_build_object('success',true,'settlement_id',v_settlement_id,
    'total_cost_usd',v_total_usd,'total_cost_syp',v_total_syp,'has_legacy_cost',false);
  INSERT INTO public.business_operations(operation_id,operation_type,actor_id,payload,result)
  VALUES(p_operation_id,'consignment_settlement',auth.uid(),v_payload,v_result);
  RETURN v_result;
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;
REVOKE ALL ON FUNCTION public.create_reviewed_consignment_settlement(uuid,uuid,uuid[],uuid[],numeric,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_reviewed_consignment_settlement(uuid,uuid,uuid[],uuid[],numeric,numeric) TO authenticated;
