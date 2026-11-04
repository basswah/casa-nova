-- Validate customer returns against the remaining quantity on the original
-- sales line. Prices are read from that line so callers cannot alter refunds.
CREATE OR REPLACE FUNCTION public.create_return(
  p_so_id uuid,
  p_reason text,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  v_item record;
  v_order record;
  v_order_item record;
  v_returned_usd numeric := 0;
  v_returned_syp numeric := 0;
  v_active_count integer;
BEGIN
  IF p_so_id IS NULL OR p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Invalid return request';
  END IF;

  -- Serialize returns for this order and reject missing or already-cancelled orders.
  SELECT id, status, total_usd, total_syp
  INTO v_order
  FROM public.sales_orders
  WHERE id = p_so_id
  FOR UPDATE;

  IF NOT FOUND OR v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'Sales order is missing or cancelled';
  END IF;

  FOR v_item IN
    SELECT * FROM jsonb_to_recordset(p_items) AS x(
      item_id uuid,
      product_id uuid,
      quantity integer
    )
  LOOP
    IF v_item.item_id IS NULL OR v_item.product_id IS NULL OR v_item.quantity IS NULL
       OR v_item.quantity <= 0 THEN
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

    UPDATE public.products
    SET quantity = quantity + v_item.quantity
    WHERE id = v_order_item.product_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product for return line no longer exists';
    END IF;

    INSERT INTO public.returns (
      so_id, product_id, quantity, unit_price_usd, unit_price_syp, reason
    ) VALUES (
      p_so_id,
      v_order_item.product_id,
      v_item.quantity,
      v_order_item.unit_price_usd,
      v_order_item.unit_price_syp,
      COALESCE(p_reason, '')
    );

    UPDATE public.sales_order_items
    SET quantity = quantity - v_item.quantity
    WHERE id = v_order_item.id;

    v_returned_usd := v_returned_usd + v_order_item.unit_price_usd * v_item.quantity;
    v_returned_syp := v_returned_syp + v_order_item.unit_price_syp * v_item.quantity;
  END LOOP;

  UPDATE public.sales_orders
  SET total_usd = GREATEST(0, v_order.total_usd - v_returned_usd),
      total_syp = GREATEST(0, v_order.total_syp - v_returned_syp)
  WHERE id = p_so_id;

  SELECT COUNT(*) INTO v_active_count
  FROM public.sales_order_items
  WHERE so_id = p_so_id AND quantity > 0;

  IF v_active_count = 0 THEN
    UPDATE public.sales_orders
    SET status = 'cancelled', total_usd = 0, total_syp = 0
    WHERE id = p_so_id;
  END IF;

  RETURN jsonb_build_object('success', true);
EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;
