-- The legacy wrapper expects a table, while complete_sale returns jsonb.
-- Preserve the wrapper's signature and grants when it exists.
DO $migration$
BEGIN
  IF to_regprocedure('public.complete_sale_atomic(numeric,numeric,jsonb)') IS NOT NULL THEN
    EXECUTE $definition$
      CREATE OR REPLACE FUNCTION public.complete_sale_atomic(
        p_total_usd numeric, p_total_syp numeric, p_items jsonb
      ) RETURNS TABLE(success boolean, order_id uuid, error text)
      LANGUAGE plpgsql SET search_path = '' AS $body$
      DECLARE result jsonb;
      BEGIN
        result := public.complete_sale(p_total_usd, p_total_syp, p_items);
        RETURN QUERY SELECT (result->>'success')::boolean,
          (result->>'order_id')::uuid, result->>'error';
      END;
      $body$
    $definition$;
  END IF;
END;
$migration$;
