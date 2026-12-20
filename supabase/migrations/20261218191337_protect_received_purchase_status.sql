-- Receiving a purchase changes stock in the purchase RPC. A status-only
-- update cannot reverse or perform that movement.
SET lock_timeout = '5s';
SET statement_timeout = '45s';

CREATE FUNCTION public.guard_purchase_order_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status
     AND (OLD.status='pending' AND NEW.status='cancelled') IS NOT TRUE THEN
    RAISE EXCEPTION 'Only pending purchase orders can be cancelled. Received orders require a stock reversal.'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_purchase_order_status() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER purchase_orders_guard_status
  BEFORE UPDATE OF status ON public.purchase_orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_purchase_order_status();

RESET lock_timeout;
RESET statement_timeout;
