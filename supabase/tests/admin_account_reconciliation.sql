-- Uses the rollback-only helpers created by role_access.sql.
SELECT set_config('test.review',gen_random_uuid()::text,true),
  set_config('test.orphan',gen_random_uuid()::text,true);
UPDATE public.profiles SET is_active=true WHERE id=current_setting('test.admin')::uuid;
SELECT pg_temp.login(current_setting('test.admin'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.must_deny('SELECT public.admin_assert_account_access(auth.uid())','browser cannot assert another actor');
SELECT pg_temp.must_deny(format('SELECT public.resolve_admin_user_failure(%L,%L)',
  current_setting('test.admin'),current_setting('test.review')),'browser cannot resolve directly');
RESET ROLE;

SELECT pg_temp.login('','service_role');
SET LOCAL ROLE service_role;
SELECT pg_temp.assert_true(public.admin_assert_account_access(current_setting('test.admin')::uuid,
  current_setting('test.cashier')::uuid),'active admin may manage cashier');
SELECT pg_temp.must_deny(format('SELECT public.admin_assert_account_access(%L)',
  current_setting('test.manager')),'service cannot use a manager as actor');
SELECT pg_temp.must_deny(format('SELECT public.admin_assert_account_access(%L,%L,NULL,false)',
  current_setting('test.admin'),current_setting('test.admin')),'admin cannot disable admin');
INSERT INTO public.admin_user_update_failures(id,actor_id,target_id,auth_fields,profile_fields,failed_stage,failure_code)
VALUES(current_setting('test.review')::uuid,current_setting('test.admin')::uuid,
  current_setting('test.orphan')::uuid,ARRAY['password'],ARRAY['role'],'create_profile_cleanup','cleanup_failed');
SELECT pg_temp.must_deny(format('SELECT public.resolve_admin_user_failure(%L,%L)',
  current_setting('test.manager'),current_setting('test.review')),'manager cannot resolve');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.cashier'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.admin_user_update_failures),'cashier cannot read reviews');
RESET ROLE;
SELECT pg_temp.login(current_setting('test.admin'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM public.admin_user_update_failures
  WHERE id=current_setting('test.review')::uuid),'admin can read orphan review');
RESET ROLE;
SELECT pg_temp.login('','service_role');
SET LOCAL ROLE service_role;
SELECT pg_temp.assert_true(public.resolve_admin_user_failure(current_setting('test.admin')::uuid,
  current_setting('test.review')::uuid),'admin may mark reviewed');
SELECT pg_temp.assert_true(NOT public.resolve_admin_user_failure(current_setting('test.admin')::uuid,
  current_setting('test.review')::uuid),'resolution is idempotent');
SELECT pg_temp.assert_true((SELECT resolved_by=current_setting('test.admin')::uuid AND resolved_at IS NOT NULL
  FROM public.admin_user_update_failures WHERE id=current_setting('test.review')::uuid),'review records actor and time');
RESET ROLE;
