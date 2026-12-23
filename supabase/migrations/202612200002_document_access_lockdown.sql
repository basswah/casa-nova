-- Apply after the updated client is deployed and legacy consumers are retired.
-- See docs/document-access-b01.ar.md for the rollout sequence.
SET lock_timeout = '5s';
SET statement_timeout = '45s';

DO $$
DECLARE t text; cols text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales_orders','sales_order_items','returns','purchase_orders',
    'purchase_order_items','purchase_returns','inventory_movements','consignment_settlements',
    'consignment_settlement_items','consignment_settlement_adjustments','business_operations'] LOOP
    SELECT string_agg(quote_ident(attname),',' ORDER BY attnum) INTO cols
      FROM pg_attribute WHERE attrelid=format('public.%I',t)::regclass AND attnum>0 AND NOT attisdropped;
    EXECUTE format('REVOKE INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON TABLE public.%I FROM PUBLIC,anon,authenticated',t);
    EXECUTE format('REVOKE INSERT (%s),UPDATE (%s),REFERENCES (%s) ON TABLE public.%I FROM PUBLIC,anon,authenticated',cols,cols,cols,t);
  END LOOP;
  SELECT string_agg(quote_ident(attname),',' ORDER BY attnum) INTO cols
    FROM pg_attribute WHERE attrelid='public.sales_order_items'::regclass AND attnum>0 AND NOT attisdropped;
  REVOKE SELECT ON TABLE public.sales_order_items FROM PUBLIC,anon,authenticated;
  EXECUTE format('REVOKE SELECT (%s) ON TABLE public.sales_order_items FROM PUBLIC,anon,authenticated',cols);
END $$;

GRANT SELECT (id,so_id,product_id,quantity,unit_price_usd,unit_price_syp,line_total_usd,line_total_syp,
  created_at,is_settled,settled_at,product_name_snapshot,product_sku_snapshot,is_consignment_snapshot,snapshot_source)
  ON public.sales_order_items TO authenticated;

-- Versioned SECURITY DEFINER RPCs retain access to their internal helpers.
DO $$ DECLARE f record; BEGIN
  FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prokind='f' AND
      (p.proname IN ('complete_sale','complete_sale_atomic','create_return','receive_stock',
        'create_purchase_invoice','create_purchase_return','delete_purchase_return')
       OR (p.proname='adjust_stock' AND p.pronargs=3))
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.signature);
  END LOOP;
END $$;
RESET lock_timeout;
RESET statement_timeout;
