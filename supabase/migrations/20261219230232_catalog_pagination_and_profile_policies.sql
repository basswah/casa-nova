-- Bound lock waits for the small hosted tables. Indexes support the catalog,
-- sales history and purchase detail queries used by the client.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- Harden the legacy wrapper when present on the hosted database. Keep its
-- signature, invoker security and existing grants.
DO $migration$
BEGIN
  IF to_regprocedure('public.complete_sale_atomic(numeric,numeric,jsonb)') IS NOT NULL THEN
    EXECUTE $definition$
      CREATE OR REPLACE FUNCTION public.complete_sale_atomic(
        p_total_usd numeric, p_total_syp numeric, p_items jsonb
      ) RETURNS TABLE(success boolean, order_id uuid, error text)
      LANGUAGE plpgsql SET search_path = '' AS $body$
      BEGIN
        RETURN QUERY SELECT * FROM public.complete_sale(p_total_usd, p_total_syp, p_items);
      END;
      $body$
    $definition$;
  END IF;
END;
$migration$;
CREATE INDEX IF NOT EXISTS products_created_at_id_page_idx
  ON public.products(created_at DESC NULLS LAST,id DESC);
CREATE INDEX IF NOT EXISTS sales_order_items_order_page_idx
  ON public.sales_order_items(so_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS sales_order_items_created_at_id_page_idx
  ON public.sales_order_items(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS purchase_order_items_order_product_idx
  ON public.purchase_order_items(po_id,product_id);

-- A single SELECT policy preserves own-profile access even for disabled users.
DROP POLICY IF EXISTS profiles_read_own ON public.profiles;
DROP POLICY IF EXISTS profiles_read_admin ON public.profiles;
CREATE POLICY profiles_read ON public.profiles FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT public.has_app_role(ARRAY['admin'])));

-- Evaluate the role check once per statement in the frequently read policies.
ALTER POLICY products_staff_read ON public.products
  USING ((SELECT public.has_app_role(ARRAY['admin','manager','cashier'])));
ALTER POLICY products_manager_write ON public.products
  USING ((SELECT public.has_app_role(ARRAY['admin','manager'])))
  WITH CHECK ((SELECT public.has_app_role(ARRAY['admin','manager'])));
ALTER POLICY staff_read ON public.sales_orders
  USING ((SELECT public.has_app_role(ARRAY['admin','manager','cashier'])));
ALTER POLICY manager_write ON public.sales_orders
  USING ((SELECT public.has_app_role(ARRAY['admin','manager'])))
  WITH CHECK ((SELECT public.has_app_role(ARRAY['admin','manager'])));
ALTER POLICY staff_read ON public.sales_order_items
  USING ((SELECT public.has_app_role(ARRAY['admin','manager','cashier'])));
ALTER POLICY manager_write ON public.sales_order_items
  USING ((SELECT public.has_app_role(ARRAY['admin','manager'])))
  WITH CHECK ((SELECT public.has_app_role(ARRAY['admin','manager'])));
ALTER POLICY manager_access ON public.purchase_order_items
  USING ((SELECT public.has_app_role(ARRAY['admin','manager'])))
  WITH CHECK ((SELECT public.has_app_role(ARRAY['admin','manager'])));
