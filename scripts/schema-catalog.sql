-- Read-only public schema catalog. Run as a role with catalog visibility.
-- No business rows are included.
WITH tables AS (
  SELECT c.oid, c.relname AS name, c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p')
), cols AS (
  SELECT t.name AS table_name, a.attname AS column_name, a.atttypid, a.attnum,
    pg_get_expr(d.adbin,d.adrelid) AS default_expr,
    format_type(a.atttypid,a.atttypmod) AS formatted_type,
    i.udt_name, i.data_type, i.is_nullable, i.numeric_precision, i.numeric_scale
  FROM tables t JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped
  LEFT JOIN pg_attrdef d ON d.adrelid=t.oid AND d.adnum=a.attnum
  JOIN information_schema.columns i ON i.table_schema='public' AND i.table_name=t.name AND i.column_name=a.attname
), funcs AS (
  SELECT p.*, pg_get_function_identity_arguments(p.oid) AS args
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.prokind='f'
)
SELECT jsonb_build_object(
  'tables', (SELECT coalesce(jsonb_agg(jsonb_build_object('name',name,'rls',rls,'force_rls',force_rls) ORDER BY name),'[]') FROM tables),
  'columns', (SELECT coalesce(jsonb_agg(jsonb_build_object('table',table_name,'column',column_name,
    'udt',udt_name,'type',data_type,'nullable',is_nullable,'precision',numeric_precision,'scale',numeric_scale)
    ORDER BY table_name,column_name),'[]') FROM cols),
  'column_access', (SELECT coalesce(jsonb_agg(jsonb_build_object('table',table_name,'column',column_name,'default',default_expr,
    'anon_select',has_column_privilege('anon',format('public.%I',table_name),column_name,'SELECT'),
    'authenticated_select',has_column_privilege('authenticated',format('public.%I',table_name),column_name,'SELECT'),
    'authenticated_insert',has_column_privilege('authenticated',format('public.%I',table_name),column_name,'INSERT'),
    'authenticated_update',has_column_privilege('authenticated',format('public.%I',table_name),column_name,'UPDATE'))
    ORDER BY table_name,column_name),'[]') FROM cols),
  'indexes', (SELECT coalesce(jsonb_agg(jsonb_build_object('table',tablename,'name',indexname,'definition',indexdef)
    ORDER BY tablename,indexname),'[]') FROM pg_indexes WHERE schemaname='public'),
  'constraints', (SELECT coalesce(jsonb_agg(jsonb_build_object('table',t.name,'name',c.conname,
    'definition',pg_get_constraintdef(c.oid)) ORDER BY t.name,c.conname),'[]')
    FROM pg_constraint c JOIN tables t ON t.oid=c.conrelid),
  'policies', (SELECT coalesce(jsonb_agg(jsonb_build_object('table',tablename,'name',policyname,'cmd',cmd,
    'roles',roles,'using',qual,'check',with_check) ORDER BY tablename,policyname),'[]')
    FROM pg_policies WHERE schemaname='public'),
  'triggers', (SELECT coalesce(jsonb_agg(jsonb_build_object('table',t.name,'name',g.tgname,
    'definition',pg_get_triggerdef(g.oid)) ORDER BY t.name,g.tgname),'[]')
    FROM pg_trigger g JOIN tables t ON t.oid=g.tgrelid WHERE NOT g.tgisinternal),
  'functions', (SELECT coalesce(jsonb_agg(jsonb_build_object('name',proname,'args',args,
    'normalized_body_hash',md5(replace(prosrc,chr(13)||chr(10),chr(10))),
    'security_definer',prosecdef,'config',proconfig,
    'anon_execute',has_function_privilege('anon',oid,'EXECUTE'),
    'authenticated_execute',has_function_privilege('authenticated',oid,'EXECUTE'))
    ORDER BY proname,args),'[]') FROM funcs)
) AS catalog;
