-- Historical names are captured for new lines. Existing lines remain unknown.
ALTER TABLE public.purchase_order_items ADD COLUMN product_name_snapshot text;

CREATE FUNCTION public.capture_purchase_item_name()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.product_id IS NOT DISTINCT FROM OLD.product_id OR NEW.product_id IS NULL THEN
      NEW.product_name_snapshot := OLD.product_name_snapshot;
      RETURN NEW;
    END IF;
  END IF;
  SELECT p.name INTO NEW.product_name_snapshot
    FROM public.products p WHERE p.id = NEW.product_id;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.capture_purchase_item_name() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER capture_purchase_item_name
  BEFORE INSERT OR UPDATE OF product_id, product_name_snapshot ON public.purchase_order_items
  FOR EACH ROW EXECUTE FUNCTION public.capture_purchase_item_name();
