-- Keep voided returns out of legacy client queries while retaining the audit row.
-- Security-definer RPCs and database administrators can still access the row.
CREATE POLICY purchase_returns_hide_voided
  ON public.purchase_returns AS RESTRICTIVE
  FOR SELECT TO authenticated
  USING (voided_at IS NULL);
