-- Add idempotent sales and customer-return RPCs without removing the v1 API.
-- Apply only after 202612140001_atomic_purchase_inventory.sql.

CREATE TABLE IF NOT EXISTS public.business_operations (
  operation_id uuid PRIMARY KEY,
  operation_type text NOT NULL CHECK (operation_type IN (
    'sale','sales_return','purchase_invoice','purchase_return','purchase_return_void','stock_adjustment'
  )),
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  payload jsonb NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.business_operations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_operations FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.complete_sale_v2(
  p_operation_id uuid, p_items jsonb, p_payment_method text DEFAULT 'cash'
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_payload jsonb;
  v_existing public.business_operations%ROWTYPE;
  v_result jsonb;
  v_total_usd numeric;
  v_total_syp numeric;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager','cashier']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_operation_id IS NULL THEN RAISE EXCEPTION 'Operation ID is required'; END IF;
  v_payload := jsonb_build_object('items',p_items,'payment_method',COALESCE(p_payment_method,'cash'));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text,0));
  SELECT * INTO v_existing FROM public.business_operations WHERE operation_id=p_operation_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing.actor_id IS DISTINCT FROM auth.uid() OR v_existing.operation_type<>'sale'
       OR v_existing.payload IS DISTINCT FROM v_payload THEN
      RETURN jsonb_build_object('success',false,'error','Operation ID conflict');
    END IF;
    RETURN v_existing.result;
  END IF;

  SELECT COALESCE(round(sum(x.quantity*x.unit_price_usd),2),0),
         COALESCE(round(sum(x.quantity*x.unit_price_syp),2),0)
  INTO v_total_usd,v_total_syp
  FROM jsonb_to_recordset(p_items) AS x(product_id uuid,quantity integer,unit_price_usd numeric,unit_price_syp numeric);
  v_result := public.complete_sale(v_total_usd,v_total_syp,p_items,p_payment_method);
  INSERT INTO public.business_operations(operation_id,operation_type,actor_id,payload,result)
  VALUES(p_operation_id,'sale',auth.uid(),v_payload,v_result);
  RETURN v_result;
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_return_v2(
  p_operation_id uuid,p_so_id uuid,p_reason text,p_items jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_payload jsonb;
  v_existing public.business_operations%ROWTYPE;
  v_result jsonb;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager','cashier']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_operation_id IS NULL THEN RAISE EXCEPTION 'Operation ID is required'; END IF;
  v_payload := jsonb_build_object('so_id',p_so_id,'reason',p_reason,'items',p_items);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text,0));
  SELECT * INTO v_existing FROM public.business_operations WHERE operation_id=p_operation_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing.actor_id IS DISTINCT FROM auth.uid() OR v_existing.operation_type<>'sales_return'
       OR v_existing.payload IS DISTINCT FROM v_payload THEN
      RETURN jsonb_build_object('success',false,'error','Operation ID conflict');
    END IF;
    RETURN v_existing.result;
  END IF;
  v_result := public.create_return(p_so_id,p_reason,p_items);
  INSERT INTO public.business_operations(operation_id,operation_type,actor_id,payload,result)
  VALUES(p_operation_id,'sales_return',auth.uid(),v_payload,v_result);
  RETURN v_result;
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_operation_status(p_operation_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_operation public.business_operations%ROWTYPE;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager','cashier']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO v_operation FROM public.business_operations
  WHERE operation_id=p_operation_id AND actor_id=auth.uid();
  IF NOT FOUND THEN RETURN jsonb_build_object('found',false); END IF;
  RETURN jsonb_build_object('found',true,'result',v_operation.result);
END;
$$;

REVOKE ALL ON FUNCTION public.complete_sale_v2(uuid,jsonb,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.create_return_v2(uuid,uuid,text,jsonb) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.get_operation_status(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.complete_sale_v2(uuid,jsonb,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_return_v2(uuid,uuid,text,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_operation_status(uuid) TO authenticated;
