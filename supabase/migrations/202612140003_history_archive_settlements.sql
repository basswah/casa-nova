-- Immutable sale-time snapshots, catalog retirement, store-day dates and
-- auditable consignment settlements. Apply after migrations 001 and 002.

ALTER TABLE public.products ADD COLUMN IF NOT EXISTS archived_at timestamptz;
GRANT SELECT (archived_at) ON public.products TO authenticated;
REVOKE DELETE ON public.products FROM PUBLIC, anon, authenticated;

ALTER TABLE public.sales_orders ADD COLUMN IF NOT EXISTS business_date date;
UPDATE public.sales_orders
SET business_date = (created_at AT TIME ZONE 'Asia/Damascus')::date
WHERE business_date IS NULL;
UPDATE public.sales_orders SET business_date=order_date WHERE business_date IS NULL;
ALTER TABLE public.sales_orders ALTER COLUMN business_date SET NOT NULL;
CREATE INDEX IF NOT EXISTS sales_orders_business_day_idx
  ON public.sales_orders(business_date,status,id);

CREATE OR REPLACE FUNCTION public.set_sales_business_day()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.business_date := (COALESCE(NEW.created_at,now()) AT TIME ZONE 'Asia/Damascus')::date;
  NEW.order_date := NEW.business_date;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS sales_orders_set_business_day ON public.sales_orders;
CREATE TRIGGER sales_orders_set_business_day
  BEFORE INSERT ON public.sales_orders
  FOR EACH ROW EXECUTE FUNCTION public.set_sales_business_day();

-- The stored totals are generated from these prices, so PostgreSQL will not
-- allow changing the price precision while the generated columns exist.
-- They contain no independent data and are safely recomputed below.
ALTER TABLE public.sales_order_items
  DROP COLUMN IF EXISTS line_total_usd,
  DROP COLUMN IF EXISTS line_total_syp;

ALTER TABLE public.sales_order_items
  ALTER COLUMN unit_price_usd TYPE numeric(14,6) USING unit_price_usd::numeric(14,6),
  ALTER COLUMN unit_price_syp TYPE numeric(16,6) USING unit_price_syp::numeric(16,6);
ALTER TABLE public.sales_order_items
  ADD COLUMN line_total_usd numeric(12,2) GENERATED ALWAYS AS (quantity * unit_price_usd) STORED,
  ADD COLUMN line_total_syp numeric(12,2) GENERATED ALWAYS AS (quantity * unit_price_syp) STORED;
ALTER TABLE public.returns
  ALTER COLUMN unit_price_usd TYPE numeric(14,6) USING unit_price_usd::numeric(14,6),
  ALTER COLUMN unit_price_syp TYPE numeric(16,6) USING unit_price_syp::numeric(16,6);

ALTER TABLE public.sales_order_items
  ADD COLUMN IF NOT EXISTS product_name_snapshot text,
  ADD COLUMN IF NOT EXISTS product_sku_snapshot text,
  ADD COLUMN IF NOT EXISTS unit_cost_usd_snapshot numeric(14,6),
  ADD COLUMN IF NOT EXISTS unit_cost_syp_snapshot numeric(16,6),
  ADD COLUMN IF NOT EXISTS supplier_id_snapshot uuid,
  ADD COLUMN IF NOT EXISTS supplier_name_snapshot text,
  ADD COLUMN IF NOT EXISTS is_consignment_snapshot boolean,
  ADD COLUMN IF NOT EXISTS snapshot_source text NOT NULL DEFAULT 'legacy_unknown';

UPDATE public.sales_order_items i
SET product_name_snapshot=COALESCE(i.product_name_snapshot,p.name),
    product_sku_snapshot=COALESCE(i.product_sku_snapshot,p.sku),
    supplier_name_snapshot=COALESCE(i.supplier_name_snapshot,s.name),
    snapshot_source='legacy_unknown'
FROM public.products p
LEFT JOIN public.suppliers s ON s.id=p.supplier_id
WHERE i.product_id=p.id AND i.product_name_snapshot IS NULL;

CREATE OR REPLACE FUNCTION public.capture_sale_item_snapshot()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_product public.products%ROWTYPE; v_supplier_name text;
BEGIN
  IF NEW.product_id IS NULL THEN RAISE EXCEPTION 'A new sale line requires a product'; END IF;
  SELECT * INTO v_product FROM public.products WHERE id=NEW.product_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
  IF v_product.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Archived products cannot be sold'; END IF;
  SELECT name INTO v_supplier_name FROM public.suppliers WHERE id=v_product.supplier_id;
  NEW.product_name_snapshot:=v_product.name;
  NEW.product_sku_snapshot:=v_product.sku;
  NEW.unit_cost_usd_snapshot:=v_product.cost_usd;
  NEW.unit_cost_syp_snapshot:=v_product.cost_syp;
  NEW.supplier_id_snapshot:=v_product.supplier_id;
  NEW.supplier_name_snapshot:=v_supplier_name;
  NEW.is_consignment_snapshot:=v_product.is_consignment;
  NEW.snapshot_source:='sale_transaction';
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS sales_order_items_capture_snapshot ON public.sales_order_items;
CREATE TRIGGER sales_order_items_capture_snapshot
  BEFORE INSERT ON public.sales_order_items
  FOR EACH ROW EXECUTE FUNCTION public.capture_sale_item_snapshot();

CREATE TABLE IF NOT EXISTS public.consignment_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid REFERENCES public.suppliers(id) ON DELETE SET NULL,
  supplier_name_snapshot text NOT NULL,
  total_cost_usd numeric(14,2),
  total_cost_syp numeric(16,0),
  status text NOT NULL CHECK (status IN ('settled','legacy_unverified')),
  has_legacy_cost boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.consignment_settlement_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id uuid NOT NULL REFERENCES public.consignment_settlements(id) ON DELETE RESTRICT,
  sales_order_item_id uuid REFERENCES public.sales_order_items(id) ON DELETE SET NULL,
  product_name_snapshot text NOT NULL,
  supplier_id_snapshot uuid,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_cost_usd_snapshot numeric(14,6),
  unit_cost_syp_snapshot numeric(16,6),
  line_total_usd numeric(14,2),
  line_total_syp numeric(16,0),
  source text NOT NULL CHECK (source IN ('sale_snapshot','legacy_current_catalog','legacy_unknown')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS consignment_settlement_item_once_idx
  ON public.consignment_settlement_items(sales_order_item_id)
  WHERE sales_order_item_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.consignment_settlement_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id uuid REFERENCES public.consignment_settlements(id) ON DELETE RESTRICT,
  sales_order_item_id uuid REFERENCES public.sales_order_items(id) ON DELETE SET NULL,
  return_id uuid UNIQUE REFERENCES public.returns(id) ON DELETE RESTRICT,
  supplier_id uuid REFERENCES public.suppliers(id) ON DELETE SET NULL,
  supplier_name_snapshot text,
  product_name_snapshot text NOT NULL,
  quantity_delta integer NOT NULL CHECK (quantity_delta < 0),
  unit_cost_usd_snapshot numeric(14,6),
  unit_cost_syp_snapshot numeric(16,6),
  amount_usd numeric(14,2),
  amount_syp numeric(16,0),
  source text NOT NULL CHECK (source IN ('return_after_settlement','legacy_unverified')),
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS consignment_adjustments_pending_idx
  ON public.consignment_settlement_adjustments(supplier_id,created_at)
  WHERE settlement_id IS NULL;

ALTER TABLE public.consignment_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consignment_settlement_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consignment_settlement_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.consignment_settlements,public.consignment_settlement_items,
  public.consignment_settlement_adjustments FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.consignment_settlements,public.consignment_settlement_items,
  public.consignment_settlement_adjustments TO authenticated;
DROP POLICY IF EXISTS consignment_settlements_manager_read ON public.consignment_settlements;
CREATE POLICY consignment_settlements_manager_read ON public.consignment_settlements
  FOR SELECT TO authenticated USING (public.has_app_role(ARRAY['admin','manager']));
DROP POLICY IF EXISTS consignment_settlement_items_manager_read ON public.consignment_settlement_items;
CREATE POLICY consignment_settlement_items_manager_read ON public.consignment_settlement_items
  FOR SELECT TO authenticated USING (public.has_app_role(ARRAY['admin','manager']));
DROP POLICY IF EXISTS consignment_settlement_adjustments_manager_read ON public.consignment_settlement_adjustments;
CREATE POLICY consignment_settlement_adjustments_manager_read ON public.consignment_settlement_adjustments
  FOR SELECT TO authenticated USING (public.has_app_role(ARRAY['admin','manager']));

CREATE OR REPLACE FUNCTION public.record_settled_consignment_return()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_item public.sales_order_items%ROWTYPE; v_supplier_name text;
BEGIN
  SELECT * INTO v_item FROM public.sales_order_items
  WHERE so_id=NEW.so_id AND product_id=NEW.product_id
  ORDER BY created_at,id LIMIT 1 FOR UPDATE;
  IF FOUND AND v_item.is_settled AND COALESCE(v_item.is_consignment_snapshot,false) THEN
    SELECT name INTO v_supplier_name FROM public.suppliers WHERE id=v_item.supplier_id_snapshot;
    INSERT INTO public.consignment_settlement_adjustments(
      sales_order_item_id,return_id,supplier_id,supplier_name_snapshot,product_name_snapshot,
      quantity_delta,unit_cost_usd_snapshot,unit_cost_syp_snapshot,amount_usd,amount_syp,
      source,created_by)
    VALUES(v_item.id,NEW.id,v_item.supplier_id_snapshot,v_supplier_name,
      COALESCE(v_item.product_name_snapshot,'Unknown product'),-NEW.quantity,
      v_item.unit_cost_usd_snapshot,v_item.unit_cost_syp_snapshot,
      CASE WHEN v_item.unit_cost_usd_snapshot IS NULL THEN NULL
        ELSE -round(NEW.quantity*v_item.unit_cost_usd_snapshot,2) END,
      CASE WHEN v_item.unit_cost_syp_snapshot IS NULL THEN NULL
        ELSE -round(NEW.quantity*v_item.unit_cost_syp_snapshot,0) END,
      CASE WHEN v_item.supplier_id_snapshot IS NULL OR v_item.unit_cost_usd_snapshot IS NULL
        THEN 'legacy_unverified' ELSE 'return_after_settlement' END,auth.uid());
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS returns_create_settlement_adjustment ON public.returns;
CREATE TRIGGER returns_create_settlement_adjustment
  AFTER INSERT ON public.returns
  FOR EACH ROW EXECUTE FUNCTION public.record_settled_consignment_return();

CREATE OR REPLACE FUNCTION public.create_consignment_settlement(
  p_operation_id uuid,p_supplier_id uuid,p_sales_item_ids uuid[]
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_payload jsonb; v_existing public.business_operations%ROWTYPE; v_result jsonb;
  v_settlement_id uuid; v_supplier_name text; v_total_usd numeric:=0; v_total_syp numeric:=0;
  v_has_legacy boolean:=false; v_item record; v_pending record;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin','manager']) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_operation_id IS NULL OR p_supplier_id IS NULL OR
    (COALESCE(cardinality(p_sales_item_ids),0)=0 AND NOT EXISTS (
      SELECT 1 FROM public.consignment_settlement_adjustments
      WHERE supplier_id=p_supplier_id AND settlement_id IS NULL)) THEN
    RAISE EXCEPTION 'Invalid settlement request';
  END IF;
  v_payload:=jsonb_build_object('supplier_id',p_supplier_id,'sales_item_ids',to_jsonb(p_sales_item_ids));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text,0));
  SELECT * INTO v_existing FROM public.business_operations WHERE operation_id=p_operation_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing.actor_id IS DISTINCT FROM auth.uid() OR v_existing.operation_type<>'consignment_settlement'
      OR v_existing.payload IS DISTINCT FROM v_payload THEN
      RETURN jsonb_build_object('success',false,'error','Operation ID conflict');
    END IF;
    RETURN v_existing.result;
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_sales_item_ids) x GROUP BY x HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Duplicate sales item in settlement';
  END IF;
  SELECT name INTO v_supplier_name FROM public.suppliers WHERE id=p_supplier_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Supplier not found'; END IF;

  FOR v_item IN
    SELECT i.id,i.product_id,i.quantity,i.product_name_snapshot,i.supplier_id_snapshot,
      i.unit_cost_usd_snapshot,i.unit_cost_syp_snapshot,i.is_consignment_snapshot,
      p.name,p.supplier_id,p.cost_usd,p.cost_syp,p.is_consignment
    FROM public.sales_order_items i LEFT JOIN public.products p ON p.id=i.product_id
    WHERE i.id=ANY(p_sales_item_ids) ORDER BY i.id FOR UPDATE OF i
  LOOP
    IF v_item.quantity<=0 OR COALESCE(v_item.is_consignment_snapshot,v_item.is_consignment,false)=false
      OR COALESCE(v_item.supplier_id_snapshot,v_item.supplier_id) IS DISTINCT FROM p_supplier_id
      OR EXISTS(SELECT 1 FROM public.sales_order_items i WHERE i.id=v_item.id AND i.is_settled) THEN
      RAISE EXCEPTION 'Settlement line is invalid or already settled';
    END IF;
    IF v_item.unit_cost_usd_snapshot IS NULL OR v_item.unit_cost_syp_snapshot IS NULL THEN
      v_has_legacy:=true;
    END IF;
    v_total_usd:=v_total_usd+v_item.quantity*COALESCE(v_item.unit_cost_usd_snapshot,v_item.cost_usd,0);
    v_total_syp:=v_total_syp+v_item.quantity*COALESCE(v_item.unit_cost_syp_snapshot,v_item.cost_syp,0);
  END LOOP;
  IF (SELECT count(*) FROM public.sales_order_items WHERE id=ANY(p_sales_item_ids))<>COALESCE(cardinality(p_sales_item_ids),0) THEN
    RAISE EXCEPTION 'A settlement line was not found';
  END IF;
  FOR v_pending IN SELECT * FROM public.consignment_settlement_adjustments
    WHERE supplier_id=p_supplier_id AND settlement_id IS NULL ORDER BY id FOR UPDATE
  LOOP
    IF v_pending.amount_usd IS NULL OR v_pending.amount_syp IS NULL THEN
      RAISE EXCEPTION 'Unverified consignment return must be reconciled before settlement';
    END IF;
    v_total_usd:=v_total_usd+v_pending.amount_usd;
    v_total_syp:=v_total_syp+v_pending.amount_syp;
  END LOOP;
  v_total_usd:=round(v_total_usd,2); v_total_syp:=round(v_total_syp,0);
  INSERT INTO public.consignment_settlements(supplier_id,supplier_name_snapshot,total_cost_usd,
    total_cost_syp,status,has_legacy_cost,created_by)
  VALUES(p_supplier_id,v_supplier_name,v_total_usd,v_total_syp,'settled',v_has_legacy,auth.uid())
  RETURNING id INTO v_settlement_id;

  INSERT INTO public.consignment_settlement_items(settlement_id,sales_order_item_id,
    product_name_snapshot,supplier_id_snapshot,quantity,unit_cost_usd_snapshot,
    unit_cost_syp_snapshot,line_total_usd,line_total_syp,source)
  SELECT v_settlement_id,i.id,COALESCE(i.product_name_snapshot,p.name),p_supplier_id,i.quantity,
    COALESCE(i.unit_cost_usd_snapshot,p.cost_usd),COALESCE(i.unit_cost_syp_snapshot,p.cost_syp),
    round(i.quantity*COALESCE(i.unit_cost_usd_snapshot,p.cost_usd),2),
    round(i.quantity*COALESCE(i.unit_cost_syp_snapshot,p.cost_syp),0),
    CASE WHEN i.unit_cost_usd_snapshot IS NULL THEN 'legacy_current_catalog' ELSE 'sale_snapshot' END
  FROM public.sales_order_items i LEFT JOIN public.products p ON p.id=i.product_id
  WHERE i.id=ANY(p_sales_item_ids);
  UPDATE public.sales_order_items SET is_settled=true,settled_at=now(),settled_by=auth.uid()
  WHERE id=ANY(p_sales_item_ids);
  UPDATE public.consignment_settlement_adjustments SET settlement_id=v_settlement_id
  WHERE supplier_id=p_supplier_id AND settlement_id IS NULL;

  v_result:=jsonb_build_object('success',true,'settlement_id',v_settlement_id,
    'total_cost_usd',v_total_usd,'total_cost_syp',v_total_syp,'has_legacy_cost',v_has_legacy);
  INSERT INTO public.business_operations(operation_id,operation_type,actor_id,payload,result)
  VALUES(p_operation_id,'consignment_settlement',auth.uid(),v_payload,v_result);
  RETURN v_result;
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success',false,'error',SQLERRM);
END;
$$;

ALTER TABLE public.business_operations DROP CONSTRAINT IF EXISTS business_operations_operation_type_check;
ALTER TABLE public.business_operations ADD CONSTRAINT business_operations_operation_type_check
  CHECK (operation_type IN ('sale','sales_return','purchase_invoice','purchase_return',
    'purchase_return_void','stock_adjustment','consignment_settlement'));
REVOKE UPDATE ON public.sales_order_items FROM authenticated;
REVOKE ALL ON FUNCTION public.create_consignment_settlement(uuid,uuid,uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_consignment_settlement(uuid,uuid,uuid[]) TO authenticated;
