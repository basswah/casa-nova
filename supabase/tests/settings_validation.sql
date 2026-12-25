-- Run within the rollback-only audit suite.
RESET ROLE;
SELECT pg_temp.login(current_setting('test.admin'),'authenticated');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true(NOT (public.save_settings_v2(gen_random_uuid(),
  '{"store_name":"Store","store_address":""}',
  jsonb_build_object('store_name',coalesce((SELECT value FROM public.settings WHERE key='store_name'),''),
    'store_address',coalesce((SELECT value FROM public.settings WHERE key='store_address'),'')))->>'success')::boolean,
  'empty store address rejected');
SELECT pg_temp.assert_true(NOT (public.save_settings_v2(gen_random_uuid(),
  jsonb_build_object('store_name',repeat('x',121),'store_address','Address'),
  jsonb_build_object('store_name',coalesce((SELECT value FROM public.settings WHERE key='store_name'),''),
    'store_address',coalesce((SELECT value FROM public.settings WHERE key='store_address'),'')))->>'success')::boolean,
  'long store name rejected');
SELECT pg_temp.assert_true(NOT (public.save_settings_v2(gen_random_uuid(),
  '{"exchange_rate":"1.1234567"}',
  jsonb_build_object('exchange_rate',coalesce((SELECT value FROM public.settings WHERE key='exchange_rate'),'0')))->>'success')::boolean,
  'excess rate precision rejected');
RESET ROLE;
