-- Characterization of current permissions using synthetic fixtures only.
-- Run after role_access.sql inside a transaction that is always rolled back.
SELECT pg_temp.login(current_setting('test.cashier'),'authenticated');
SET LOCAL ROLE authenticated;
DO $$
DECLARE v_cost numeric; v_sale jsonb; v_items jsonb; v_first jsonb; v_second jsonb;
BEGIN
  BEGIN
    SELECT unit_cost_usd_snapshot INTO v_cost FROM public.sales_order_items
    WHERE so_id=(current_setting('test.checkout')::jsonb->>'order_id')::uuid LIMIT 1;
    RAISE NOTICE 'AUDIT snapshot read allowed: %', v_cost IS NOT NULL;
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'AUDIT snapshot read denied';
  END;
  v_items := jsonb_build_array(jsonb_build_object('product_id',current_setting('test.product'),
    'quantity',1,'unit_price_usd',10,'unit_price_syp',100000));
  BEGIN
    v_first := public.complete_sale(10,100000,v_items,'cash');
    v_second := public.complete_sale(10,100000,v_items,'cash');
    RAISE NOTICE 'AUDIT legacy duplicate creates distinct orders: %',
      (v_first->>'success')::boolean AND (v_second->>'success')::boolean
      AND v_first->>'order_id' <> v_second->>'order_id';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'AUDIT legacy sale denied';
  END;
END $$;
RESET ROLE;
SELECT pg_temp.login(current_setting('test.manager'),'authenticated');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    INSERT INTO public.sales_orders(total_usd,total_syp,status,created_by)
    VALUES(999,999,'completed',auth.uid());
    RAISE NOTICE 'AUDIT direct manager sales header insert allowed';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'AUDIT direct manager sales header insert denied';
  END;
END $$;
RESET ROLE;
