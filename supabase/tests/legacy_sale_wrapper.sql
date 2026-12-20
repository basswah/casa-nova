-- The legacy wrapper exists only on some installations.
DO $test$
DECLARE result record;
BEGIN
  IF to_regprocedure('public.complete_sale_atomic(numeric,numeric,jsonb)') IS NOT NULL THEN
    PERFORM set_config('request.jwt.claim.sub','',true);
    PERFORM set_config('request.jwt.claim.role','anon',true);
    PERFORM set_config('request.jwt.claims','{}',true);
    SELECT * INTO result FROM public.complete_sale_atomic(0,0,'[]'::jsonb);
    IF result.success IS DISTINCT FROM false OR result.error IS NULL OR result.order_id IS NOT NULL THEN
      RAISE EXCEPTION 'Legacy sale wrapper must return a structured rejection';
    END IF;
  END IF;
END;
$test$;
