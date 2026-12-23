-- Auth and Postgres are separate services. Preserve unresolved failures even
-- when the target profile was never created or an account is later removed.
ALTER TABLE public.admin_user_update_failures
  DROP CONSTRAINT admin_user_update_failures_target_id_fkey,
  DROP CONSTRAINT admin_user_update_failures_actor_id_fkey,
  DROP CONSTRAINT admin_user_update_failures_failed_stage_check,
  ADD CONSTRAINT admin_user_update_failures_failed_stage_check
    CHECK (failed_stage IN ('profile_update','create_profile_cleanup','auth_authorization_recheck','auth_update_unknown')),
  ADD COLUMN resolved_at timestamptz,
  ADD COLUMN resolved_by uuid,
  ADD CONSTRAINT admin_user_update_failures_resolution_pair
    CHECK ((resolved_at IS NULL) = (resolved_by IS NULL));

CREATE INDEX admin_user_update_failures_open_idx
  ON public.admin_user_update_failures(created_at DESC) WHERE resolved_at IS NULL;

-- This check narrows the authorization window around external Auth calls.
-- The profile RPC independently locks and checks the actor when it writes.
CREATE FUNCTION public.admin_assert_account_access(
  p_actor_id uuid, p_target_id uuid DEFAULT NULL,
  p_role text DEFAULT NULL, p_is_active boolean DEFAULT NULL
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor public.profiles%ROWTYPE; v_target public.profiles%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM id FROM public.profiles
    WHERE id IN (p_actor_id,p_target_id) ORDER BY id FOR UPDATE;
  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor_id;
  IF v_actor.id IS NULL OR v_actor.role <> 'admin' OR NOT v_actor.is_active THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_target_id IS NOT NULL THEN
    SELECT * INTO v_target FROM public.profiles WHERE id = p_target_id;
    IF v_target.id IS NULL THEN RAISE EXCEPTION 'Profile not found' USING ERRCODE = 'P0002'; END IF;
    IF v_target.role = 'admin' AND (p_is_active = false OR (p_role IS NOT NULL AND p_role <> 'admin')) THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.admin_assert_account_access(uuid,uuid,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assert_account_access(uuid,uuid,text,boolean) TO service_role;

CREATE FUNCTION public.resolve_admin_user_failure(p_actor_id uuid, p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.admin_assert_account_access(p_actor_id);
  UPDATE public.admin_user_update_failures
    SET resolved_at = now(), resolved_by = p_actor_id
    WHERE id = p_id AND resolved_at IS NULL;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.resolve_admin_user_failure(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_admin_user_failure(uuid,uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
