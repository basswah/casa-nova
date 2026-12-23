ALTER TABLE public.business_operations DROP CONSTRAINT business_operations_operation_type_check;
ALTER TABLE public.business_operations ADD CONSTRAINT business_operations_operation_type_check
  CHECK (operation_type IN ('sale','sales_return','purchase_invoice','purchase_return','purchase_return_void',
    'stock_adjustment','consignment_settlement','purchase_order_cancel','settings_write'));

-- Only the guarded RPC may write settings through the client API.
REVOKE INSERT, UPDATE, DELETE ON public.settings FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.set_exchange_rate(numeric), public.bulk_update_syp_prices(numeric) FROM authenticated;
CREATE OR REPLACE FUNCTION public.set_exchange_rate(p_rate numeric)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_count integer;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
  IF p_rate IS NULL OR p_rate <= 0 OR p_rate::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'Invalid exchange rate'; END IF;
  INSERT INTO public.settings(key,value,updated_at) VALUES('exchange_rate',p_rate::text,now())
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=now();
  SELECT count(*)::integer INTO v_count FROM public.products;
  RETURN v_count;
END $$;

CREATE FUNCTION public.save_settings_v2(p_operation_id uuid,p_values jsonb,p_expected jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_existing public.business_operations%ROWTYPE; v_payload jsonb; v_result jsonb;
  v_key text; v_current text; v_rate numeric; v_count integer:=0;
BEGIN
  IF p_operation_id IS NULL OR jsonb_typeof(p_values) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_expected) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid settings request'; END IF;
  IF p_values ? 'exchange_rate' THEN
    IF p_values - 'exchange_rate' <> '{}'::jsonb OR NOT public.has_app_role(ARRAY['admin','manager']) THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
  ELSE
    IF NOT public.has_app_role(ARRAY['admin']) OR NOT (p_values ?& ARRAY['store_name','store_address'])
      OR p_values - ARRAY['store_name','store_address'] <> '{}'::jsonb THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
  END IF;
  IF (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(p_values) key)
      IS DISTINCT FROM (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(p_expected) key)
    OR EXISTS (SELECT 1 FROM jsonb_each(p_values) WHERE jsonb_typeof(value)<>'string')
    OR EXISTS (SELECT 1 FROM jsonb_each(p_expected) WHERE jsonb_typeof(value)<>'string') THEN
    RAISE EXCEPTION 'Invalid settings values'; END IF;
  v_payload:=jsonb_build_object('values',p_values,'expected',p_expected);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text,0));
  SELECT * INTO v_existing FROM public.business_operations WHERE operation_id=p_operation_id;
  IF FOUND THEN
    IF v_existing.actor_id IS DISTINCT FROM auth.uid() OR v_existing.operation_type<>'settings_write'
      OR v_existing.payload IS DISTINCT FROM v_payload THEN RAISE EXCEPTION 'Operation ID conflict'; END IF;
    RETURN v_existing.result;
  END IF;
  -- All settings writers use this lock, including the row creation case.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('casa-nova-settings',0));
  FOR v_key IN SELECT key FROM jsonb_object_keys(p_values) key ORDER BY key LOOP
    SELECT value INTO v_current FROM public.settings WHERE key=v_key FOR UPDATE;
    IF (v_key='exchange_rate' AND coalesce(v_current,'0')::numeric IS DISTINCT FROM (p_expected->>v_key)::numeric)
      OR (v_key<>'exchange_rate' AND coalesce(v_current,'') IS DISTINCT FROM (p_expected->>v_key)) THEN
      RETURN jsonb_build_object('success',false,'error','Settings changed elsewhere'); END IF;
  END LOOP;
  IF p_values ? 'exchange_rate' THEN
    v_rate:=(p_values->>'exchange_rate')::numeric;
    v_count:=public.set_exchange_rate(v_rate);
  ELSE
    IF btrim(p_values->>'store_name')='' THEN RAISE EXCEPTION 'Store name required'; END IF;
    INSERT INTO public.settings(key,value,updated_at)
      SELECT key,value,now() FROM jsonb_each_text(p_values)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=now();
  END IF;
  v_result:=jsonb_build_object('success',true,'count',v_count);
  INSERT INTO public.business_operations(operation_id,operation_type,actor_id,payload,result)
    VALUES(p_operation_id,'settings_write',auth.uid(),v_payload,v_result);
  RETURN v_result;
EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('success',false,'error',SQLERRM);
END $$;
REVOKE ALL ON FUNCTION public.save_settings_v2(uuid,jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_settings_v2(uuid,jsonb,jsonb) TO authenticated;

ALTER FUNCTION public.get_operation_status(uuid,text) RENAME TO get_operation_status_legacy;
REVOKE ALL ON FUNCTION public.get_operation_status_legacy(uuid,text) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.get_operation_status(p_operation_id uuid,p_operation_type text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_result jsonb;
BEGIN
  IF p_operation_type='settings_write' THEN
    IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
    SELECT result INTO v_result FROM public.business_operations
      WHERE operation_id=p_operation_id AND operation_type='settings_write' AND actor_id=auth.uid();
    IF NOT FOUND THEN RETURN jsonb_build_object('found',false); END IF;
    RETURN jsonb_build_object('found',true,'result',v_result);
  END IF;
  RETURN public.get_operation_status_legacy(p_operation_id,p_operation_type);
END $$;
REVOKE ALL ON FUNCTION public.get_operation_status(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_operation_status(uuid,text) TO authenticated;
NOTIFY pgrst, 'reload schema';
