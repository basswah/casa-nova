-- Keep supplier links in historical purchases and consignment records.
-- Unreferenced suppliers can still be deleted.
DO $$
DECLARE fk record;
BEGIN
  FOR fk IN
    SELECT c.conname, c.conrelid::regclass AS relation,
           pg_get_constraintdef(c.oid) AS definition
    FROM pg_constraint c
    WHERE c.contype = 'f' AND c.confrelid = 'public.suppliers'::regclass
      AND c.confdeltype = 'n'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.relation, fk.conname);
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', fk.relation, fk.conname,
      replace(fk.definition, 'ON DELETE SET NULL', 'ON DELETE RESTRICT'));
  END LOOP;
END;
$$;
