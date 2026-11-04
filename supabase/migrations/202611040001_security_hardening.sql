-- Staff access is granted from database profiles, never user-editable metadata.
-- Run after 202610180002_role_based_access.sql. Existing staff keep their roles.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name, role, is_active)
  VALUES (NEW.id, NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)),
    'cashier', false);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_profile_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.profiles SET email = NEW.email, updated_at = now() WHERE id = NEW.id;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.has_app_role(ARRAY['admin']);
$$;

-- Replace every legacy policy on the app tables. Permissive policies are ORed,
-- so leaving even one old "authenticated can do everything" policy is unsafe.
DO $$
DECLARE p record; t text;
BEGIN
  FOR p IN SELECT schemaname, tablename, policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = ANY(ARRAY[
      'profiles','products','categories','suppliers','settings','sales_orders',
      'sales_order_items','returns','purchase_orders','purchase_order_items',
      'purchase_needs','purchase_returns'])
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['profiles','products','categories','suppliers','settings',
    'sales_orders','sales_order_items','returns','purchase_orders','purchase_order_items',
    'purchase_needs','purchase_returns']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
  END LOOP;
END;
$$;

GRANT USAGE ON SCHEMA public TO authenticated, service_role;
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.profiles TO authenticated;
CREATE POLICY profiles_read_own ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid());
CREATE POLICY profiles_read_admin ON public.profiles FOR SELECT TO authenticated
  USING (public.has_app_role(ARRAY['admin']));
-- Profile writes are exclusively through the admin Edge Function (service role).

GRANT SELECT (id,name,sku,image_url,category_id,price_usd,price_syp,quantity,
  is_consignment,created_at,updated_at) ON public.products TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.products TO authenticated;
CREATE POLICY products_staff_read ON public.products FOR SELECT TO authenticated
  USING (public.has_app_role(ARRAY['admin','manager','cashier']));
CREATE POLICY products_manager_write ON public.products FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin','manager']))
  WITH CHECK (public.has_app_role(ARRAY['admin','manager']));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories TO authenticated;
CREATE POLICY categories_staff_read ON public.categories FOR SELECT TO authenticated
  USING (public.has_app_role(ARRAY['admin','manager','cashier']));
CREATE POLICY categories_manager_write ON public.categories FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin','manager']))
  WITH CHECK (public.has_app_role(ARRAY['admin','manager']));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.settings TO authenticated;
CREATE POLICY settings_staff_read ON public.settings FOR SELECT TO authenticated
  USING (public.has_app_role(ARRAY['admin','manager','cashier']));
CREATE POLICY settings_admin_write ON public.settings FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin'])) WITH CHECK (public.has_app_role(ARRAY['admin']));

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['sales_orders','sales_order_items','returns'] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('CREATE POLICY staff_read ON public.%I FOR SELECT TO authenticated USING (public.has_app_role(ARRAY[''admin'',''manager'',''cashier'']))', t);
    EXECUTE format('CREATE POLICY manager_write ON public.%I FOR ALL TO authenticated USING (public.has_app_role(ARRAY[''admin'',''manager''])) WITH CHECK (public.has_app_role(ARRAY[''admin'',''manager'']))', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['suppliers','purchase_orders','purchase_order_items','purchase_needs','purchase_returns'] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('CREATE POLICY manager_access ON public.%I FOR ALL TO authenticated USING (public.has_app_role(ARRAY[''admin'',''manager''])) WITH CHECK (public.has_app_role(ARRAY[''admin'',''manager'']))', t);
  END LOOP;
END $$;

-- Remove legacy SQL-execution and SECURITY DEFINER entry points from API roles.
-- Extension functions are preserved (e.g. UUID defaults).
DO $$ DECLARE f record; BEGIN
  FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass
        AND d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.signature);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.has_app_role(text[]), public.is_admin(),
  public.manager_product_data(uuid[]), public.complete_sale(numeric,numeric,jsonb,text),
  public.create_return(uuid,text,jsonb), public.receive_stock(uuid,integer,numeric,numeric),
  public.bulk_update_syp_prices(numeric) TO authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- PostgreSQL bypasses RLS inside these RPCs: each one must check an active role.
-- Do not retain an old overload of checkout that bypasses the guarded signature.
DROP FUNCTION IF EXISTS public.complete_sale(numeric,numeric,jsonb);

CREATE OR REPLACE FUNCTION public.complete_sale(
  p_total_usd numeric, p_total_syp numeric, p_items jsonb, p_payment_method text DEFAULT 'cash'
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_order_id uuid; v_item record; v_product public.products%ROWTYPE;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager','cashier']) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN RAISE EXCEPTION 'Invalid sale request'; END IF;
  IF jsonb_array_length(p_items) NOT BETWEEN 1 AND 500
    OR p_total_usd IS NULL OR p_total_syp IS NULL OR p_total_usd < 0 OR p_total_syp < 0
    OR p_total_usd::text IN ('NaN','Infinity','-Infinity')
    OR p_total_syp::text IN ('NaN','Infinity','-Infinity')
    OR p_payment_method IS DISTINCT FROM 'cash' THEN RAISE EXCEPTION 'Invalid sale request'; END IF;
  INSERT INTO public.sales_orders(total_usd,total_syp,payment_method,status,created_by)
    VALUES (0,0,'cash','completed',auth.uid()) RETURNING id INTO v_order_id;
  FOR v_item IN SELECT * FROM jsonb_to_recordset(p_items) AS x(
    product_id uuid, quantity integer, unit_price_usd numeric, unit_price_syp numeric
  ) ORDER BY product_id LOOP
    IF v_item.product_id IS NULL OR v_item.quantity IS NULL OR v_item.quantity <= 0
      OR v_item.unit_price_usd IS NULL OR v_item.unit_price_syp IS NULL
      OR v_item.unit_price_usd < 0 OR v_item.unit_price_syp < 0
      OR v_item.unit_price_usd::text IN ('NaN','Infinity','-Infinity')
      OR v_item.unit_price_syp::text IN ('NaN','Infinity','-Infinity') THEN
      RAISE EXCEPTION 'Invalid sale line';
    END IF;
    SELECT * INTO v_product FROM public.products WHERE id = v_item.product_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
    IF v_product.quantity < v_item.quantity THEN RAISE EXCEPTION 'Insufficient stock'; END IF;
    INSERT INTO public.sales_order_items(so_id,product_id,quantity,unit_price_usd,unit_price_syp)
      VALUES(v_order_id,v_item.product_id,v_item.quantity,v_item.unit_price_usd,v_item.unit_price_syp);
    UPDATE public.products SET quantity = quantity - v_item.quantity WHERE id = v_item.product_id;
  END LOOP;
  -- Custom prices/discounts remain supported. Header totals come from the actual
  -- stored lines, so a caller cannot forge the sale total or exploit rounding.
  UPDATE public.sales_orders SET
    total_usd = (SELECT COALESCE(sum(line_total_usd),0) FROM public.sales_order_items WHERE so_id = v_order_id),
    total_syp = (SELECT COALESCE(sum(line_total_syp),0) FROM public.sales_order_items WHERE so_id = v_order_id)
    WHERE id = v_order_id;
  RETURN jsonb_build_object('success',true,'order_id',v_order_id);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success',false,'error',SQLERRM);
END $$;
REVOKE ALL ON FUNCTION public.complete_sale(numeric,numeric,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_sale(numeric,numeric,jsonb,text) TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.account_access_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL,
  target_id uuid NOT NULL,
  previous_role text,
  new_role text NOT NULL,
  previous_active boolean,
  new_active boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.account_access_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_access_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.account_access_audit TO authenticated;
GRANT ALL ON public.account_access_audit TO service_role;
CREATE POLICY admin_read_access_audit ON public.account_access_audit FOR SELECT TO authenticated
  USING (public.has_app_role(ARRAY['admin']));

-- The Edge Function verifies the caller JWT, then supplies its verified UUID.
-- This RPC is not executable by any browser role, including signed-in admins.
CREATE OR REPLACE FUNCTION public.admin_update_profile(
  p_actor_id uuid, p_user_id uuid, p_display_name text DEFAULT NULL,
  p_role text DEFAULT NULL, p_is_active boolean DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor public.profiles%ROWTYPE; v_target public.profiles%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM id FROM public.profiles WHERE id IN (p_actor_id,p_user_id) ORDER BY id FOR UPDATE;
  SELECT * INTO v_actor FROM public.profiles WHERE id = p_actor_id;
  IF v_actor.id IS NULL OR v_actor.role <> 'admin' OR NOT v_actor.is_active THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_target FROM public.profiles WHERE id = p_user_id;
  IF v_target.id IS NULL THEN RAISE EXCEPTION 'Profile not found'; END IF;
  IF p_role IS NOT NULL AND p_role NOT IN ('admin','manager','cashier') THEN RAISE EXCEPTION 'Invalid role'; END IF;
  IF v_target.role = 'admin' AND (p_is_active = false OR (p_role IS NOT NULL AND p_role <> 'admin')) THEN
    RAISE EXCEPTION 'Cannot disable or downgrade an admin';
  END IF;
  UPDATE public.profiles SET display_name = COALESCE(p_display_name,display_name),
    role = COALESCE(p_role,role), is_active = COALESCE(p_is_active,is_active), updated_at = now()
    WHERE id = p_user_id;
  IF v_target.role IS DISTINCT FROM COALESCE(p_role,v_target.role)
    OR v_target.is_active IS DISTINCT FROM COALESCE(p_is_active,v_target.is_active) THEN
    INSERT INTO public.account_access_audit(actor_id,target_id,previous_role,new_role,previous_active,new_active)
      VALUES(p_actor_id,p_user_id,v_target.role,COALESCE(p_role,v_target.role),v_target.is_active,COALESCE(p_is_active,v_target.is_active));
  END IF;
  RETURN jsonb_build_object('success',true);
END $$;
REVOKE ALL ON FUNCTION public.admin_update_profile(uuid,uuid,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_profile(uuid,uuid,text,text,boolean) TO service_role;

NOTIFY pgrst, 'reload schema';
