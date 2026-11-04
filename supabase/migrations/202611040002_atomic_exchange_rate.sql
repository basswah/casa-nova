-- Saving the rate and repricing the catalog must commit or roll back together.
-- The trigger also covers older deployed clients that still upsert settings.
CREATE OR REPLACE FUNCTION public.sync_exchange_rate_prices()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_rate numeric;
BEGIN
  BEGIN
    v_rate := NEW.value::numeric;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'Exchange rate must be a finite positive number' USING ERRCODE='22023';
  END;
  IF v_rate IS NULL OR v_rate <= 0 OR v_rate::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'Exchange rate must be a finite positive number' USING ERRCODE='22023';
  END IF;
  -- Include old, consignment and zero-stock products. Invoice line prices are
  -- historical and deliberately remain untouched.
  UPDATE public.products SET
    price_syp = round(coalesce(price_usd,0) * v_rate),
    cost_syp = round(coalesce(cost_usd,0) * v_rate),
    updated_at = now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.sync_exchange_rate_prices() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS sync_exchange_rate_prices ON public.settings;
CREATE TRIGGER sync_exchange_rate_prices
AFTER INSERT OR UPDATE ON public.settings FOR EACH ROW
WHEN (NEW.key = 'exchange_rate') EXECUTE FUNCTION public.sync_exchange_rate_prices();

CREATE OR REPLACE FUNCTION public.set_exchange_rate(p_rate numeric)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_count integer;
BEGIN
  IF NOT public.has_app_role(ARRAY['admin']) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501';
  END IF;
  IF p_rate IS NULL OR p_rate <= 0 OR p_rate::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'Exchange rate must be a finite positive number' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.settings(key,value,updated_at)
    VALUES('exchange_rate',p_rate::text,now())
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at;
  SELECT count(*)::integer INTO v_count FROM public.products;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION public.set_exchange_rate(numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_exchange_rate(numeric) TO authenticated, service_role;

-- Compatibility for the previous two-request frontend. It cannot reprice the
-- catalog independently of the configured rate, or be called by a manager.
CREATE OR REPLACE FUNCTION public.bulk_update_syp_prices(p_rate numeric)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.set_exchange_rate(p_rate);
$$;
REVOKE ALL ON FUNCTION public.bulk_update_syp_prices(numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_update_syp_prices(numeric) TO authenticated, service_role;

-- Repair any mismatch left by a previous two-request save, using the rate that
-- is already configured. This is part of the same migration transaction.
UPDATE public.settings SET value=value,updated_at=now() WHERE key='exchange_rate';

NOTIFY pgrst, 'reload schema';
