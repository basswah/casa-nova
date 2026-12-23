-- Run after role_access.sql in a rollback-only transaction.
SELECT set_config('test.opening_product',gen_random_uuid()::text,true);
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity,is_consignment,supplier_id)
VALUES(current_setting('test.opening_product')::uuid,'Opening stock',10,1000,3,300,3,false,NULL);
RESET ROLE;
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM public.inventory_movements
  WHERE product_id=current_setting('test.opening_product')::uuid AND quantity_delta=3
    AND result_quantity=3 AND created_by=current_setting('test.manager')::uuid),'opening stock movement');
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    INSERT INTO public.products(name,price_usd,price_syp,cost_usd,cost_syp,quantity,is_consignment,supplier_id)
    VALUES('Missing supplier',10,1000,3,300,0,true,NULL);
    RAISE EXCEPTION 'Consignment without supplier was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
RESET ROLE;
