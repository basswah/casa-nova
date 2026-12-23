CREATE FUNCTION public.require_positive_product_price() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.price_usd IS NOT DISTINCT FROM OLD.price_usd
    AND NEW.price_syp IS NOT DISTINCT FROM OLD.price_syp THEN RETURN NEW; END IF;
  IF NEW.price_usd IS NULL OR NEW.price_syp IS NULL OR NEW.price_usd<=0 OR NEW.price_syp<=0
    OR NEW.price_usd::text IN ('NaN','Infinity','-Infinity')
    OR NEW.price_syp::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'Product sale price must be positive'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.require_positive_product_price() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER positive_product_price AFTER INSERT OR UPDATE OF price_usd,price_syp ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.require_positive_product_price();

CREATE FUNCTION public.require_positive_purchase_price() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.unit_price_usd IS NULL OR NEW.unit_price_syp IS NULL
    OR NEW.unit_price_usd<=0 OR NEW.unit_price_syp<=0
    OR NEW.unit_price_usd::text IN ('NaN','Infinity','-Infinity')
    OR NEW.unit_price_syp::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'Purchase unit prices must be positive'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.require_positive_purchase_price() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER positive_purchase_price AFTER INSERT OR UPDATE OF unit_price_usd,unit_price_syp ON public.purchase_order_items
  FOR EACH ROW EXECUTE FUNCTION public.require_positive_purchase_price();
