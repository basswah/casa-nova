-- Role-based authorization for the application tables.
-- All role checks use the database profile row, never client-supplied metadata.
CREATE OR REPLACE FUNCTION public.has_app_role(p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = auth.uid()
      AND p.is_active
      AND p.role = ANY (p_roles)
  );
$$;

REVOKE ALL ON FUNCTION public.has_app_role(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_app_role(text[]) TO authenticated;

-- These operational tables were previously provisioned from standalone SQL files.
-- Keep the migration deployable on projects where those files were not applied.
CREATE TABLE IF NOT EXISTS public.purchase_needs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  quantity integer NOT NULL DEFAULT 1,
  notes text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ordered')),
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_purchase_needs_status ON public.purchase_needs(status);
CREATE INDEX IF NOT EXISTS idx_purchase_needs_created_at ON public.purchase_needs(created_at DESC);

CREATE TABLE IF NOT EXISTS public.purchase_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  po_id uuid REFERENCES public.purchase_orders(id) ON DELETE SET NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price_usd numeric(12,2) NOT NULL DEFAULT 0,
  unit_price_syp numeric(15,0) NOT NULL DEFAULT 0,
  reason text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_purchase_returns_product ON public.purchase_returns(product_id);
CREATE INDEX IF NOT EXISTS idx_purchase_returns_po ON public.purchase_returns(po_id);
CREATE INDEX IF NOT EXISTS idx_purchase_returns_created_at ON public.purchase_returns(created_at DESC);

ALTER TABLE public.purchase_needs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_returns ENABLE ROW LEVEL SECURITY;

-- Remove the previous authenticated-user-can-write-everything policies.
DROP POLICY IF EXISTS "authenticated_all_settings" ON public.settings;
DROP POLICY IF EXISTS "authenticated_all_products" ON public.products;
DROP POLICY IF EXISTS "authenticated_all_categories" ON public.categories;
DROP POLICY IF EXISTS "authenticated_all_suppliers" ON public.suppliers;
DROP POLICY IF EXISTS "authenticated_all_sales_orders" ON public.sales_orders;
DROP POLICY IF EXISTS "authenticated_all_sales_order_items" ON public.sales_order_items;
DROP POLICY IF EXISTS "authenticated_all_purchase_orders" ON public.purchase_orders;
DROP POLICY IF EXISTS "authenticated_all_purchase_order_items" ON public.purchase_order_items;
DROP POLICY IF EXISTS "authenticated_all_returns" ON public.returns;
DROP POLICY IF EXISTS "Authenticated users can manage purchase_needs" ON public.purchase_needs;
DROP POLICY IF EXISTS "Authenticated users can manage purchase_returns" ON public.purchase_returns;

-- Profiles: users may read their own profile; only admins may read others.
DROP POLICY IF EXISTS "profiles_read_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_read_admin" ON public.profiles;
DROP POLICY IF EXISTS "profiles_admin_all" ON public.profiles;
CREATE POLICY "profiles_read_own" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid());
CREATE POLICY "profiles_read_admin" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.has_app_role(ARRAY['admin']));
CREATE POLICY "profiles_admin_write" ON public.profiles
  FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin']))
  WITH CHECK (public.has_app_role(ARRAY['admin']));

-- Catalog data is visible to active staff; only admin/manager can change it.
CREATE POLICY "products_staff_read" ON public.products
  FOR SELECT TO authenticated USING (public.has_app_role(ARRAY['admin', 'manager', 'cashier']));
CREATE POLICY "products_manager_write" ON public.products
  FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin', 'manager']))
  WITH CHECK (public.has_app_role(ARRAY['admin', 'manager']));

-- PostgreSQL RLS controls rows, not columns. Remove table-wide SELECT so cashiers
-- cannot retrieve purchase costs or supplier links through direct PostgREST calls.
REVOKE SELECT ON TABLE public.products FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, name, sku, image_url, category_id, price_usd, price_syp, quantity,
  is_consignment, created_at, updated_at
) ON TABLE public.products TO authenticated;

CREATE OR REPLACE FUNCTION public.manager_product_data(p_product_ids uuid[] DEFAULT NULL)
RETURNS SETOF jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.has_app_role(ARRAY['admin', 'manager']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  RETURN QUERY
  SELECT to_jsonb(p) || jsonb_build_object(
    'category', CASE WHEN c.id IS NULL THEN NULL
      ELSE jsonb_build_object('id', c.id, 'name', c.name, 'created_at', c.created_at)
    END
  )
  FROM public.products AS p
  LEFT JOIN public.categories AS c ON c.id = p.category_id
  WHERE p_product_ids IS NULL OR p.id = ANY(p_product_ids);
END;
$$;
REVOKE ALL ON FUNCTION public.manager_product_data(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.manager_product_data(uuid[]) TO authenticated;

CREATE POLICY "categories_staff_read" ON public.categories
  FOR SELECT TO authenticated USING (public.has_app_role(ARRAY['admin', 'manager', 'cashier']));
CREATE POLICY "categories_manager_write" ON public.categories
  FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin', 'manager']))
  WITH CHECK (public.has_app_role(ARRAY['admin', 'manager']));

CREATE POLICY "suppliers_manager_read" ON public.suppliers
  FOR SELECT TO authenticated USING (public.has_app_role(ARRAY['admin', 'manager']));
CREATE POLICY "suppliers_manager_write" ON public.suppliers
  FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin', 'manager']))
  WITH CHECK (public.has_app_role(ARRAY['admin', 'manager']));

CREATE POLICY "settings_staff_read" ON public.settings
  FOR SELECT TO authenticated USING (public.has_app_role(ARRAY['admin', 'manager', 'cashier']));
CREATE POLICY "settings_admin_write" ON public.settings
  FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin']))
  WITH CHECK (public.has_app_role(ARRAY['admin']));

-- Sales history is readable by active staff. Direct edits are limited to managers;
-- cashier checkout and customer returns use the guarded RPCs below.
CREATE POLICY "sales_orders_staff_read" ON public.sales_orders
  FOR SELECT TO authenticated USING (public.has_app_role(ARRAY['admin', 'manager', 'cashier']));
CREATE POLICY "sales_orders_manager_write" ON public.sales_orders
  FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin', 'manager']))
  WITH CHECK (public.has_app_role(ARRAY['admin', 'manager']));
CREATE POLICY "sales_items_staff_read" ON public.sales_order_items
  FOR SELECT TO authenticated USING (public.has_app_role(ARRAY['admin', 'manager', 'cashier']));
CREATE POLICY "sales_items_manager_write" ON public.sales_order_items
  FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin', 'manager']))
  WITH CHECK (public.has_app_role(ARRAY['admin', 'manager']));
CREATE POLICY "returns_staff_read" ON public.returns
  FOR SELECT TO authenticated USING (public.has_app_role(ARRAY['admin', 'manager', 'cashier']));
CREATE POLICY "returns_manager_write" ON public.returns
  FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin', 'manager']))
  WITH CHECK (public.has_app_role(ARRAY['admin', 'manager']));

-- Purchase and consignment operations belong to admins and operational managers.
CREATE POLICY "purchase_orders_manager_access" ON public.purchase_orders
  FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin', 'manager']))
  WITH CHECK (public.has_app_role(ARRAY['admin', 'manager']));
CREATE POLICY "purchase_items_manager_access" ON public.purchase_order_items
  FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin', 'manager']))
  WITH CHECK (public.has_app_role(ARRAY['admin', 'manager']));
CREATE POLICY "purchase_needs_manager_access" ON public.purchase_needs
  FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin', 'manager']))
  WITH CHECK (public.has_app_role(ARRAY['admin', 'manager']));
CREATE POLICY "purchase_returns_manager_access" ON public.purchase_returns
  FOR ALL TO authenticated
  USING (public.has_app_role(ARRAY['admin', 'manager']))
  WITH CHECK (public.has_app_role(ARRAY['admin', 'manager']));

-- Uploads and cleanup are manager/admin operations. Images remain publicly readable
-- because the product-images bucket is configured as public.
DROP POLICY IF EXISTS "product_images_insert" ON storage.objects;
DROP POLICY IF EXISTS "product_images_delete" ON storage.objects;
CREATE POLICY "product_images_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND public.has_app_role(ARRAY['admin', 'manager'])
  );
CREATE POLICY "product_images_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND public.has_app_role(ARRAY['admin', 'manager'])
  );

-- Atomic workflows need narrowly scoped SECURITY DEFINER functions because direct
-- table writes are intentionally denied to cashiers. Never trust role metadata.
DROP FUNCTION IF EXISTS public.complete_sale(numeric, numeric, jsonb);

CREATE OR REPLACE FUNCTION public.complete_sale(
  p_total_usd numeric,
  p_total_syp numeric,
  p_items jsonb,
  p_payment_method text DEFAULT 'cash'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order_id uuid;
  v_item record;
  v_product public.products%ROWTYPE;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin', 'manager', 'cashier']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_total_usd IS NULL OR p_total_usd < 0 OR p_total_syp IS NULL OR p_total_syp < 0
     OR p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Invalid sale request';
  END IF;
  IF COALESCE(p_payment_method, 'cash') <> 'cash' THEN
    RAISE EXCEPTION 'Unsupported payment method';
  END IF;

  INSERT INTO public.sales_orders (total_usd, total_syp, payment_method, status, created_by)
  VALUES (p_total_usd, p_total_syp, 'cash', 'completed', auth.uid())
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_to_recordset(p_items) AS x(
    product_id uuid, quantity integer, unit_price_usd numeric, unit_price_syp numeric
  ) LOOP
    IF v_item.product_id IS NULL OR v_item.quantity IS NULL OR v_item.quantity <= 0
       OR v_item.unit_price_usd IS NULL OR v_item.unit_price_usd < 0
       OR v_item.unit_price_syp IS NULL OR v_item.unit_price_syp < 0 THEN
      RAISE EXCEPTION 'Invalid sale line';
    END IF;

    SELECT * INTO v_product
    FROM public.products
    WHERE id = v_item.product_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product not found';
    END IF;
    IF v_product.quantity < v_item.quantity THEN
      RAISE EXCEPTION 'Insufficient stock for product %', v_product.name;
    END IF;

    INSERT INTO public.sales_order_items (
      so_id, product_id, quantity, unit_price_usd, unit_price_syp
    ) VALUES (
      v_order_id, v_item.product_id, v_item.quantity,
      v_item.unit_price_usd, v_item.unit_price_syp
    );

    UPDATE public.products
    SET quantity = quantity - v_item.quantity
    WHERE id = v_item.product_id;
  END LOOP;

  RETURN jsonb_build_object('success', true, 'order_id', v_order_id);
EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_return(p_so_id uuid, p_reason text, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item record;
  v_order record;
  v_order_item record;
  v_returned_usd numeric := 0;
  v_returned_syp numeric := 0;
  v_active_count integer;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin', 'manager', 'cashier']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_so_id IS NULL OR p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Invalid return request';
  END IF;

  SELECT id, status, total_usd, total_syp INTO v_order
  FROM public.sales_orders WHERE id = p_so_id FOR UPDATE;
  IF NOT FOUND OR v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'Sales order is missing or cancelled';
  END IF;

  FOR v_item IN
    SELECT * FROM jsonb_to_recordset(p_items) AS x(item_id uuid, product_id uuid, quantity integer)
  LOOP
    IF v_item.item_id IS NULL OR v_item.product_id IS NULL
       OR v_item.quantity IS NULL OR v_item.quantity <= 0 THEN
      RAISE EXCEPTION 'Invalid return line';
    END IF;

    SELECT id, product_id, quantity, unit_price_usd, unit_price_syp
    INTO v_order_item
    FROM public.sales_order_items
    WHERE id = v_item.item_id AND so_id = p_so_id
    FOR UPDATE;
    IF NOT FOUND OR v_order_item.product_id IS DISTINCT FROM v_item.product_id THEN
      RAISE EXCEPTION 'Return line does not belong to this sales order';
    END IF;
    IF v_item.quantity > v_order_item.quantity THEN
      RAISE EXCEPTION 'Return quantity exceeds the unreturned quantity';
    END IF;

    UPDATE public.products SET quantity = quantity + v_item.quantity
    WHERE id = v_order_item.product_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product for return line no longer exists';
    END IF;

    INSERT INTO public.returns (so_id, product_id, quantity, unit_price_usd, unit_price_syp, reason)
    VALUES (p_so_id, v_order_item.product_id, v_item.quantity, v_order_item.unit_price_usd,
            v_order_item.unit_price_syp, COALESCE(p_reason, ''));
    UPDATE public.sales_order_items SET quantity = quantity - v_item.quantity
    WHERE id = v_order_item.id;

    v_returned_usd := v_returned_usd + v_order_item.unit_price_usd * v_item.quantity;
    v_returned_syp := v_returned_syp + v_order_item.unit_price_syp * v_item.quantity;
  END LOOP;

  UPDATE public.sales_orders
  SET total_usd = GREATEST(0, v_order.total_usd - v_returned_usd),
      total_syp = GREATEST(0, v_order.total_syp - v_returned_syp)
  WHERE id = p_so_id;

  SELECT COUNT(*) INTO v_active_count FROM public.sales_order_items
  WHERE so_id = p_so_id AND quantity > 0;
  IF v_active_count = 0 THEN
    UPDATE public.sales_orders SET status = 'cancelled', total_usd = 0, total_syp = 0
    WHERE id = p_so_id;
  END IF;

  RETURN jsonb_build_object('success', true);
EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.receive_stock(
  p_product_id uuid, p_quantity integer, p_unit_cost_usd numeric, p_unit_cost_syp numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_product public.products%ROWTYPE;
  v_total_qty integer;
  v_new_cost_usd numeric;
  v_new_cost_syp numeric;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin', 'manager']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_quantity IS NULL OR p_quantity = 0 THEN RAISE EXCEPTION 'Quantity must be non-zero'; END IF;
  SELECT * INTO v_product FROM public.products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
  IF v_product.quantity + p_quantity < 0 THEN RAISE EXCEPTION 'Insufficient stock'; END IF;

  v_total_qty := v_product.quantity + p_quantity;
  IF p_quantity > 0 AND (p_unit_cost_usd > 0 OR p_unit_cost_syp > 0) AND v_total_qty > 0 THEN
    v_new_cost_usd := (COALESCE(v_product.cost_usd, 0) * GREATEST(0, v_product.quantity)
                       + COALESCE(p_unit_cost_usd, 0) * p_quantity) / v_total_qty;
    v_new_cost_syp := (COALESCE(v_product.cost_syp, 0) * GREATEST(0, v_product.quantity)
                       + COALESCE(p_unit_cost_syp, 0) * p_quantity) / v_total_qty;
  ELSE
    v_new_cost_usd := COALESCE(v_product.cost_usd, 0);
    v_new_cost_syp := COALESCE(v_product.cost_syp, 0);
  END IF;

  UPDATE public.products SET quantity = v_total_qty,
    cost_usd = ROUND(v_new_cost_usd, 2), cost_syp = ROUND(v_new_cost_syp, 0)
  WHERE id = p_product_id;
  RETURN jsonb_build_object('success', true);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

CREATE OR REPLACE FUNCTION public.bulk_update_syp_prices(p_rate numeric)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_count integer;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin', 'manager']) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF p_rate IS NULL OR p_rate <= 0 THEN RAISE EXCEPTION 'Exchange rate must be positive'; END IF;
  UPDATE public.products
  SET price_syp = ROUND(COALESCE(price_usd, 0) * p_rate),
      cost_syp = ROUND(COALESCE(cost_usd, 0) * p_rate);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_sale(numeric, numeric, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_return(uuid, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.receive_stock(uuid, integer, numeric, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bulk_update_syp_prices(numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.complete_sale(numeric, numeric, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_return(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.receive_stock(uuid, integer, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_update_syp_prices(numeric) TO authenticated;
