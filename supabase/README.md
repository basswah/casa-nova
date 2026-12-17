# Supabase database setup

## Rebuild an empty local database

The ordered source of truth for a new database is every file under
`supabase/migrations/`, applied in filename order. `supabase/config.toml` pins the
local Postgres major version and enables the Supabase services those migrations
expect. With Docker running, rebuild and verify the full migration chain:

```powershell
supabase start
supabase db reset
node scripts/prepare-security-sql.mjs
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f .security/verify.sql
deno check supabase/functions/manage-users/index.ts
```

`db reset` drops the local database and reapplies all migrations from an empty
state. The verification SQL wraps its fixtures in a transaction and rolls them
back. The GitHub Actions workflow runs the lint, type/build, Vitest, Playwright,
full local migration replay, SQL regression suite, and Deno type check.

## Migration order

1. `202606010001_initial_schema.sql`
2. `202606010002_pos_sale_function.sql`
3. `202606130001_enable_rls.sql`
4. `202606130002_profiles.sql`
5. `202606130003_add_created_by.sql`
6. `202606130004_returns_table.sql`
7. `202607110001_fix_profiles_rls.sql`
8. `202607110002_complete_sale_v2.sql`
9. `202607110003_create_return.sql`
10. `202607110004_bulk_update_syp.sql`
11. `202607110005_receive_stock.sql`
12. `20260903_add_consignment_columns.sql`
13. `20260904_add_consignment_settlement.sql`
14. `20261006_add_product_image.sql`
15. `202610180001_harden_create_return.sql`
16. `202610180002_role_based_access.sql`
17. `202611040001_security_hardening.sql`
18. `202611040002_atomic_exchange_rate.sql`
19. `202612140001_atomic_purchase_inventory.sql`
20. `202612140002_idempotent_sales.sql`
21. `202612140003_history_archive_settlements.sql`
22. `202612150001_reporting_pagination.sql`
23. `202612150002_admin_partial_update_audit.sql`
24. `202612160001_idempotent_purchases.sql`

## Hosted database

The purchase-retry migration `202612160001_idempotent_purchases.sql` must be
applied before deploying the client that uses the new purchase and adjustment
RPCs. Apply only that file in the hosted SQL Editor, then verify the functions
and columns exist. The migration preserves legacy RPCs and records voided
returns and stock adjustments for audit. The CI regression suite exercises
replay, conflicts, role denial and stock effects in a rolled-back transaction.

Phase three was applied to the hosted Casa Nova project on 2026-12-16 after
the SQL preview and role tests passed. The hosted migration list was empty,
so the historical ledger still needs baselining before using `supabase db push`.

The hosted project predates a reliable Supabase migration ledger and has
historically been updated through SQL Editor. Do not run `supabase db push` or
replay the full migration list against it until its actual schema and migration
history have been baselined. For other hosted projects, apply the `20261215` SQL files in
order after confirming the preceding POS migrations are present. Then regenerate and run `.security/verify.sql` against
the hosted project. The scripts under `scripts/security-db.ps1` use the saved
Supabase CLI credential and execute SQL through the Management API.

For a targeted phase three preview, run `node scripts/prepare-phase-three-sql.mjs`.
This generates `.security/phase-three-preview.sql` and `.security/phase-three-apply.sql`.
The preview applies the two new migrations and runs the role and report tests in a
transaction that rolls back. The apply file commits the migrations and rolls back
the test fixtures. Both files stop if phase three objects already exist or the
required earlier objects are missing. Run the apply file only when the hosted
deployment is authorized. The index may briefly block writes to sales orders.
