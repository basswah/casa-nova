-- Record staff-created opening stock in the same transaction as the product.
CREATE OR REPLACE FUNCTION public.record_product_opening_stock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := auth.uid();
BEGIN
  IF NEW.quantity > 0 THEN
    IF v_actor IS NULL THEN
      -- Trusted SQL maintenance may run without an end-user identity.
      IF auth.role() IN ('authenticated','service_role') THEN
        RAISE EXCEPTION 'An actor is required for opening stock';
      END IF;
      RETURN NEW;
    END IF;
    INSERT INTO public.inventory_movements(product_id,quantity_delta,reason,created_by,result_quantity)
    VALUES(NEW.id,NEW.quantity,'Opening balance',v_actor,NEW.quantity);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.record_product_opening_stock() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER product_opening_stock
  AFTER INSERT ON public.products FOR EACH ROW EXECUTE FUNCTION public.record_product_opening_stock();

-- Existing unverified records remain available for reconciliation.
CREATE OR REPLACE FUNCTION public.require_consignment_supplier()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.is_consignment IS TRUE AND NEW.supplier_id IS NULL THEN
    IF TG_OP='INSERT' THEN
      RAISE EXCEPTION 'Consignment requires a supplier' USING ERRCODE='23514';
    ELSIF OLD.is_consignment IS DISTINCT FROM NEW.is_consignment
       OR OLD.supplier_id IS DISTINCT FROM NEW.supplier_id THEN
      RAISE EXCEPTION 'Consignment requires a supplier' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.require_consignment_supplier() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER product_consignment_supplier
  BEFORE INSERT OR UPDATE OF is_consignment,supplier_id ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.require_consignment_supplier();
