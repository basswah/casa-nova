-- Align the replayed schema with the hosted invoice sequence, product flag
-- and consignment index. Never invent invoice numbers for existing sales.
SET lock_timeout = '5s';
SET statement_timeout = '45s';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='sales_orders' AND column_name='invoice_number'
  ) THEN
    IF EXISTS (SELECT 1 FROM public.sales_orders) THEN
      RAISE EXCEPTION 'Existing sales need a verified invoice-number backfill before reconciliation';
    END IF;
    IF to_regclass('public.sales_orders_invoice_number_seq') IS NOT NULL THEN
      RAISE EXCEPTION 'Unexpected existing invoice sequence; review ownership before reconciliation';
    END IF;
    CREATE SEQUENCE public.sales_orders_invoice_number_seq AS integer;
    ALTER TABLE public.sales_orders ADD COLUMN invoice_number integer NOT NULL
      DEFAULT nextval('public.sales_orders_invoice_number_seq'::regclass);
    ALTER SEQUENCE public.sales_orders_invoice_number_seq OWNED BY public.sales_orders.invoice_number;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='sales_orders' AND column_name='invoice_number'
      AND data_type='integer' AND is_nullable='NO'
      AND column_default LIKE 'nextval(%'
  ) OR pg_get_serial_sequence('public.sales_orders','invoice_number') IS NULL THEN
    RAISE EXCEPTION 'Unexpected invoice-number definition; review before reconciliation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.products WHERE is_consignment IS NULL) THEN
    RAISE EXCEPTION 'Resolve unknown consignment flags before enforcing NOT NULL';
  END IF;
END $$;

ALTER TABLE public.products ALTER COLUMN is_consignment SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sales_order_items_consignment_settled
  ON public.sales_order_items(product_id) WHERE is_settled=false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indexrelid=to_regclass('public.idx_sales_order_items_consignment_settled')
      AND i.indrelid='public.sales_order_items'::regclass AND i.indisvalid
      AND pg_get_indexdef(i.indexrelid,1,true)='product_id'
      AND pg_get_expr(i.indpred,i.indrelid)='(is_settled = false)'
  ) THEN
    RAISE EXCEPTION 'Unexpected consignment index definition; review before reconciliation';
  END IF;
END $$;

RESET lock_timeout;
RESET statement_timeout;
