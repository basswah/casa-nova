SELECT jsonb_build_object(
  'tables', (SELECT jsonb_agg(jsonb_build_object('name', c.relname, 'rls', c.relrowsecurity))
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')),
  'policies', (SELECT jsonb_agg(to_jsonb(p)) FROM pg_policies p
    WHERE schemaname IN ('public', 'storage')),
  'functions', (SELECT jsonb_agg(jsonb_build_object('name', p.proname,
      'args', pg_get_function_identity_arguments(p.oid), 'definer', p.prosecdef,
      'settings', p.proconfig, 'acl', p.proacl, 'definition', pg_get_functiondef(p.oid)))
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'),
  'table_grants', (SELECT jsonb_agg(to_jsonb(g)) FROM information_schema.role_table_grants g
    WHERE table_schema = 'public' AND grantee IN ('PUBLIC', 'anon', 'authenticated')),
  'profile_counts', (SELECT jsonb_agg(to_jsonb(r)) FROM (
    SELECT role, is_active, count(*) FROM public.profiles GROUP BY role, is_active) r),
  'migration_history', to_regclass('supabase_migrations.schema_migrations')
) AS access_audit;
