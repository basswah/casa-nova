CREATE TABLE IF NOT EXISTS public.admin_user_update_failures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES public.profiles(id),
  target_id uuid NOT NULL REFERENCES public.profiles(id),
  auth_fields text[] NOT NULL CHECK (auth_fields <@ ARRAY['email','password']::text[]),
  profile_fields text[] NOT NULL CHECK (profile_fields <@ ARRAY['display_name','role','is_active']::text[]),
  failed_stage text NOT NULL CHECK (failed_stage = 'profile_update'),
  failure_code text NOT NULL CHECK (length(failure_code) BETWEEN 1 AND 32),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_user_update_failures_created_at_idx
  ON public.admin_user_update_failures (created_at DESC);

ALTER TABLE public.admin_user_update_failures ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS admin_user_update_failures_admin_read ON public.admin_user_update_failures;
REVOKE ALL ON TABLE public.admin_user_update_failures FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.admin_user_update_failures FROM authenticated;
GRANT INSERT, SELECT ON TABLE public.admin_user_update_failures TO service_role;
GRANT SELECT ON TABLE public.admin_user_update_failures TO authenticated;

CREATE POLICY admin_user_update_failures_admin_read
  ON public.admin_user_update_failures
  FOR SELECT TO authenticated
  USING (public.is_admin());
