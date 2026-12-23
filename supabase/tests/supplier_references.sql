-- Verify that deleting a supplier cannot detach existing records.
DO $$
DECLARE v_supplier uuid; v_product uuid; v_unused uuid;
BEGIN
  INSERT INTO public.suppliers(name) VALUES ('Reference test') RETURNING id INTO v_supplier;
  INSERT INTO public.products(name, price_usd, price_syp, cost_usd, cost_syp, quantity, supplier_id)
    VALUES ('Supplier reference test', 1, 100, 1, 100, 0, v_supplier) RETURNING id INTO v_product;
  BEGIN
    DELETE FROM public.suppliers WHERE id = v_supplier;
    RAISE EXCEPTION 'Referenced supplier was deleted';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  PERFORM pg_temp.assert_true((SELECT supplier_id = v_supplier FROM public.products WHERE id = v_product),
    'supplier reference preserved');
  INSERT INTO public.suppliers(name) VALUES ('Unused supplier test') RETURNING id INTO v_unused;
  DELETE FROM public.suppliers WHERE id = v_unused;
  PERFORM pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM public.suppliers WHERE id = v_unused), 'unused supplier deletable');
END;
$$;

-- The client retries the same UUID after a lost response.
SELECT set_config('test.supplier_retry',gen_random_uuid()::text,true);
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
INSERT INTO public.suppliers(id,name) VALUES(current_setting('test.supplier_retry')::uuid,'Retry supplier')
  ON CONFLICT(id) DO NOTHING;
INSERT INTO public.suppliers(id,name) VALUES(current_setting('test.supplier_retry')::uuid,'Retry supplier')
  ON CONFLICT(id) DO NOTHING;
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM public.suppliers
  WHERE id=current_setting('test.supplier_retry')::uuid),'supplier retry creates one row');
RESET ROLE;
