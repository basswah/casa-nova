CREATE TEMP TABLE exchange_history_fingerprints(table_name text, fingerprint text);
CREATE FUNCTION pg_temp.rate_assert(value boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF value IS DISTINCT FROM true THEN RAISE EXCEPTION 'Exchange rate test failed: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.rate_rejected(statement text,expected_state text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE statement;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE=expected_state THEN RETURN; ELSE RAISE; END IF;
  END;
  RAISE EXCEPTION 'Exchange rate test failed: statement unexpectedly succeeded';
END $$;
CREATE FUNCTION pg_temp.rate_login(id text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub',id,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',id,'role','authenticated')::text,true);
END $$;
DO $$ DECLARE t text; fingerprint text; BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO authenticated,anon',
    (SELECT nspname FROM pg_namespace WHERE oid=pg_my_temp_schema()));
  FOREACH t IN ARRAY ARRAY['sales_orders','sales_order_items','purchase_orders','purchase_order_items','returns','purchase_returns'] LOOP
    EXECUTE format('SELECT md5(coalesce(string_agg(row_to_json(r)::text, '''' ORDER BY id),'''')) FROM public.%I r',t) INTO fingerprint;
    INSERT INTO exchange_history_fingerprints VALUES(t,fingerprint);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.rate_assert(boolean,text),pg_temp.rate_rejected(text,text),pg_temp.rate_login(text) TO authenticated,anon;

SELECT pg_temp.rate_assert((SELECT count(*)=0 FROM public.products p
  CROSS JOIN (SELECT value::numeric AS value FROM public.settings WHERE key='exchange_rate') r
  WHERE p.price_syp IS DISTINCT FROM round(p.price_usd*r.value)
    OR p.cost_syp IS DISTINCT FROM round(p.cost_usd*r.value)), 'migration repairs the existing catalog');
SELECT set_config('test.rate_admin',gen_random_uuid()::text,true),
  set_config('test.rate_manager',gen_random_uuid()::text,true),
  set_config('test.rate_cashier',gen_random_uuid()::text,true),
  set_config('test.rate_disabled',gen_random_uuid()::text,true),
  set_config('test.rate_product',gen_random_uuid()::text,true),
  set_config('test.rate_supplier',gen_random_uuid()::text,true),
  set_config('test.rate_regular',gen_random_uuid()::text,true);
INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data,aud,role)
SELECT current_setting('test.rate_'||x)::uuid,current_setting('test.rate_'||x)||'@rate-test.invalid',
  '{}'::jsonb,'{}'::jsonb,'authenticated','authenticated'
FROM unnest(ARRAY['admin','manager','cashier','disabled']) x;
UPDATE public.profiles SET role='admin',is_active=true WHERE id=current_setting('test.rate_admin')::uuid;
UPDATE public.profiles SET role='manager',is_active=true WHERE id=current_setting('test.rate_manager')::uuid;
UPDATE public.profiles SET role='cashier',is_active=true WHERE id=current_setting('test.rate_cashier')::uuid;
UPDATE public.profiles SET role='admin',is_active=false WHERE id=current_setting('test.rate_disabled')::uuid;
INSERT INTO public.suppliers(id,name) VALUES(current_setting('test.rate_supplier')::uuid,'Rate test supplier');
INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity,is_consignment,created_at,supplier_id)
VALUES(current_setting('test.rate_product')::uuid,'Old zero-stock consignment test',25.25,999,3.25,999,0,true,'2026-01-01',current_setting('test.rate_supplier')::uuid),
  (current_setting('test.rate_regular')::uuid,'Regular product test',10,999,2,999,5,false,'2026-01-01',NULL);

SELECT pg_temp.rate_login(current_setting('test.rate_admin'));
SET LOCAL ROLE authenticated;
SELECT pg_temp.rate_assert((public.save_settings_v2(gen_random_uuid(),'{"exchange_rate":"2"}',jsonb_build_object('exchange_rate',(SELECT value FROM public.settings WHERE key='exchange_rate')))->>'success')::boolean,'guarded rate saved');
SELECT pg_temp.rate_assert((SELECT value::numeric=2 FROM public.settings WHERE key='exchange_rate'),'rate saved');
SELECT pg_temp.rate_assert((SELECT price_syp=51 AND quantity=0 AND price_usd=25.25 FROM public.products
  WHERE id=current_setting('test.rate_product')::uuid),'old zero-stock consignment product repriced with rounding');
SELECT pg_temp.rate_assert((SELECT price_syp=20 AND quantity=5 FROM public.products
  WHERE id=current_setting('test.rate_regular')::uuid),'regular product repriced without changing stock');
RESET ROLE;
SELECT pg_temp.rate_assert((SELECT cost_syp=7 AND cost_usd=3.25 FROM public.products
  WHERE id=current_setting('test.rate_product')::uuid),'cost recomputed from USD');

-- A client using the previous direct settings write gets the same atomic behavior.
UPDATE public.products SET price_syp=999,cost_syp=999 WHERE id=current_setting('test.rate_product')::uuid;
SELECT pg_temp.rate_login(current_setting('test.rate_admin'));
SET LOCAL ROLE authenticated;
SELECT pg_temp.rate_rejected('INSERT INTO public.settings(key,value) VALUES(''exchange_rate'',''2'') ON CONFLICT(key) DO UPDATE SET value=excluded.value','42501');
SELECT pg_temp.rate_assert((public.save_settings_v2(gen_random_uuid(),'{"exchange_rate":"2"}','{"exchange_rate":"2"}')->>'success')::boolean,'resave repairs prices');
SELECT pg_temp.rate_assert((SELECT price_syp=51 FROM public.products WHERE id=current_setting('test.rate_product')::uuid),'resaving the same rate repairs old prices');
SELECT pg_temp.rate_rejected('SELECT public.set_exchange_rate(0)','42501');
SELECT pg_temp.rate_rejected('SELECT public.set_exchange_rate(-1)','42501');
SELECT pg_temp.rate_rejected('SELECT public.set_exchange_rate(NULL)','42501');
SELECT pg_temp.rate_rejected('SELECT public.set_exchange_rate(''NaN''::numeric)','42501');
SELECT pg_temp.rate_rejected('SELECT public.set_exchange_rate(''Infinity''::numeric)','42501');
SELECT pg_temp.rate_rejected('SELECT public.set_exchange_rate(1e100)','42501');
SELECT pg_temp.rate_assert((SELECT value::numeric=2 FROM public.settings WHERE key='exchange_rate'),'overflow rolls back the rate');
SELECT pg_temp.rate_assert((SELECT price_syp=51 FROM public.products WHERE id=current_setting('test.rate_product')::uuid),'overflow rolls back all product prices');
SELECT pg_temp.rate_rejected('UPDATE public.settings SET value=''invalid'' WHERE key=''exchange_rate''','42501');
SELECT pg_temp.rate_rejected('UPDATE public.settings SET value=''0'' WHERE key=''exchange_rate''','42501');
SELECT pg_temp.rate_rejected('SELECT public.bulk_update_syp_prices(3)','42501');
SELECT pg_temp.rate_assert((public.save_settings_v2(gen_random_uuid(),'{"exchange_rate":"3"}','{"exchange_rate":"2"}')->>'success')::boolean,'guarded rate update');
SELECT pg_temp.rate_assert((SELECT value::numeric=3 FROM public.settings WHERE key='exchange_rate'),'legacy RPC keeps saved rate consistent');
RESET ROLE;

SELECT pg_temp.rate_login(current_setting('test.rate_manager'));
SET LOCAL ROLE authenticated;
SELECT pg_temp.rate_assert((public.save_settings_v2(gen_random_uuid(),'{"exchange_rate":"4"}','{"exchange_rate":"3"}')->>'success')::boolean,'manager may change rate');
SELECT pg_temp.rate_rejected('SELECT public.set_exchange_rate(4)','42501');
SELECT pg_temp.rate_rejected('SELECT public.bulk_update_syp_prices(4)','42501');
RESET ROLE;
SELECT pg_temp.rate_login(current_setting('test.rate_cashier'));
SET LOCAL ROLE authenticated;
SELECT pg_temp.rate_rejected('SELECT public.set_exchange_rate(4)','42501');
RESET ROLE;
SELECT pg_temp.rate_login(current_setting('test.rate_disabled'));
SET LOCAL ROLE authenticated;
SELECT pg_temp.rate_rejected('SELECT public.set_exchange_rate(4)','42501');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.rate_rejected('SELECT public.set_exchange_rate(4)','42501');
RESET ROLE;

DO $$ DECLARE r record; current_fingerprint text; BEGIN
  FOR r IN SELECT * FROM exchange_history_fingerprints LOOP
    EXECUTE format('SELECT md5(coalesce(string_agg(row_to_json(x)::text, '''' ORDER BY id),'''')) FROM public.%I x',r.table_name) INTO current_fingerprint;
    PERFORM pg_temp.rate_assert(current_fingerprint=r.fingerprint,'historical records unchanged: '||r.table_name);
  END LOOP;
END $$;
