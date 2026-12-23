CREATE TABLE public.admin_account_creations (
  operation_id uuid PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  email text NOT NULL,
  display_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','manager','cashier')),
  auth_user_id uuid,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','complete','failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_account_creations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_account_creations FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.admin_account_creations TO service_role;

CREATE FUNCTION public.find_admin_created_account(p_operation_id uuid,p_actor_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  PERFORM public.admin_assert_account_access(p_actor_id,NULL,NULL,NULL);
  SELECT u.id INTO v_id FROM auth.users u JOIN public.admin_account_creations c
    ON c.operation_id=p_operation_id AND c.actor_id=p_actor_id
    AND lower(u.email)=lower(c.email)
    AND u.raw_app_meta_data->>'admin_creation_operation_id'=c.operation_id::text;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.find_admin_created_account(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.find_admin_created_account(uuid,uuid) TO service_role;

CREATE FUNCTION public.finalize_admin_created_account(p_operation_id uuid,p_actor_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_entry public.admin_account_creations%ROWTYPE; v_id uuid;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
  PERFORM public.admin_assert_account_access(p_actor_id);
  SELECT * INTO v_entry FROM public.admin_account_creations
    WHERE operation_id=p_operation_id AND actor_id=p_actor_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','pending'); END IF;
  IF v_entry.state='failed' THEN RETURN jsonb_build_object('status','failed'); END IF;
  IF v_entry.state='complete' THEN RETURN jsonb_build_object('status','complete','id',v_entry.auth_user_id,'email',v_entry.email); END IF;
  v_id:=public.find_admin_created_account(p_operation_id,p_actor_id);
  IF v_id IS NULL THEN RETURN jsonb_build_object('status','pending'); END IF;
  PERFORM public.admin_update_profile(p_actor_id,v_id,v_entry.display_name,v_entry.role,true);
  UPDATE public.admin_account_creations SET state='complete',auth_user_id=v_id WHERE operation_id=p_operation_id;
  RETURN jsonb_build_object('status','complete','id',v_id,'email',v_entry.email);
END $$;
REVOKE ALL ON FUNCTION public.finalize_admin_created_account(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_admin_created_account(uuid,uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
