# Account and data access

The B01 document-access migrations require a staged rollout. Follow
[the B01 rollout](../docs/document-access-b01.ar.md) before applying the lockdown
after the updated client and legacy-consumer review.

The source of authority is the active row in `public.profiles`. User metadata
and interface visibility do not grant database permissions.

| Operation | Admin | Manager | Cashier |
| --- | --- | --- | --- |
| POS, store-wide sales history, customer returns | Yes | Yes | Yes |
| Inventory, purchase costs, suppliers, purchasing | Yes | Yes | No |
| Store settings changes | Yes | No | No |
| Account administration and access audit | Yes | No | No |

Disabled users and users without a profile cannot access business data. A user
may still read their own profile so the login screen can explain the problem.
All staff may read settings needed for checkout, such as the exchange rate.

Product costs are protected with column privileges. Admin/manager screens obtain
full product data through `manager_product_data`; cashier screens request only
permitted columns. Never change a cashier query to `products.select('*')`.

Sales and returns for cashiers use role-checked transactional RPCs. Checkout
totals are calculated from the stored lines, including rounding. Repeated returns
cannot exceed the original unreturned quantity. Custom prices and discounts
remain supported.

Public signup is disabled on the hosted project. The signup trigger also creates
only an inactive cashier profile, regardless of submitted role metadata. Only an
active admin calling `manage-users` can activate a profile or assign a role.
`admin_update_profile` is executable only by the service role and records access
changes in `account_access_audit`. Browser roles cannot edit profiles directly.

## Deployment and verification

The hosted `casa-nova-pos` project was hardened on 2026-11-04 using the two
`20261018000*` migrations and `202611040001_security_hardening.sql` in one
transaction. The project previously used manually applied SQL without a Supabase
migration ledger; do not run a blind `db push` against it. Baseline its migration
history before adopting that workflow.

`node scripts/prepare-security-sql.mjs` builds ignored `.security/preview.sql`,
`apply.sql`, and `verify.sql`. Preview and apply are for the initial upgrade, not
reapplication. Use `verify.sql` to test an already hardened database.

On Windows, with the existing Supabase CLI login, run:

```powershell
powershell -NoProfile -File scripts/security-db.ps1 -SqlFile .security/verify.sql
```

These SQL integration tests use temporary users and business rows in a
transaction that is rolled back. Never remove the rollback wrapper.

`node scripts/verify-live-access.mjs` additionally tests real HTTP endpoints and
JWTs. It creates disposable accounts, a product, and a sale, sends no emails, and
removes its own fixtures in `finally`. It requires server credentials from the
ignored `.env`; never expose those keys through a `VITE_` variable.

The account Edge Function accepts the configured production origin and local
development origins from `ALLOWED_ORIGINS`. Add a new deployment origin explicitly
before moving the application to another domain.

Reference: [Supabase row security](https://supabase.com/docs/guides/database/postgres/row-level-security)
and [function privileges](https://supabase.com/docs/guides/database/functions).

## Exchange rate update

`202611040002_atomic_exchange_rate.sql` makes settings writes and catalog
repricing atomic, including writes by the previous frontend. Only an active
admin may invoke `set_exchange_rate` or its legacy alias. USD prices and costs
are the conversion source; all products are included, including consignment
and zero-stock products. Historical invoices and returns remain unchanged.
Saving the same rate also repairs inconsistent product prices.

The migration was applied to the hosted project on 2026-11-04 after rollback
verification. It repaired all 225 product prices at the stored rate of 146.
The API schema cache was notified to expose `set_exchange_rate`.

Inventory and POS display prices are derived from USD and the current settings
rate, independently of stored product SYP fields. The database maintains those
fields for compatibility with older clients. Completed invoice lines keep their
historical amounts. Frontend changes remain local until separately published.

`node scripts/prepare-exchange-rate-sql.mjs` prepares ignored preview/apply SQL.
Run `.security/exchange-rate-preview.sql` through `scripts/security-db.ps1`
to check the migration and integration tests with a final rollback. This
includes invalid rates, overflow rollback, legacy client writes, permissions,
old products and historical-record integrity. The generated apply script is
for an explicitly approved deployment; do not run it during preview testing.

## Purchase inventory and operation retry updates

`202612140001_atomic_purchase_inventory.sql` adds the audited inventory
movement table and atomic purchase invoice/return RPCs. `202612140002_idempotent_sales.sql`
adds idempotent sale and customer-return RPCs while retaining the existing
version-one RPCs for older clients. `202612140003_history_archive_settlements.sql`
adds immutable sale snapshots, product archiving, Damascus business dates and
audited consignment settlements with return credits. Apply migrations 001, 002,
then 003 through the Supabase SQL Editor. Do not mark the application deployment
ready until the database functions and the updated client are both available.

After all three migrations are applied, regenerate `.security/verify.sql` with
`node scripts/prepare-security-sql.mjs` and run it using
`scripts/security-db.ps1 -SqlFile .security/verify.sql`. This script wraps
`supabase/tests/role_access.sql` in a transaction and rolls back its fixtures.
The purchase and retry integration assertions in that test file require the
corresponding migration functions to exist.

The hosted Casa Nova project received `202612150001_reporting_pagination.sql` followed by
`202612150002_admin_partial_update_audit.sql` after
`202612140003_history_archive_settlements.sql` on 2026-12-16. The first adds role-gated
aggregate/report-month RPCs and a deterministic sales-history page RPC. The
second adds a service-role write and admin-only read audit for partial account
updates. Regenerate `.security/verify.sql` and run it again; it now includes
reporting and audit access assertions alongside the role-access suite. The
1,001-row keyset boundary and tied-date behavior are covered by local Vitest.

## Release verification

B02 adds recorded refund amounts and sale/return inventory movements.
Apply its forward migration before releasing the updated client. Historical
refund amounts and movement links remain unknown until independently reconciled.
See [B02 verification and rollout](../docs/money-inventory-b02.ar.md).

The hosted migration ledger was reconciled on 2026-12-18. Check
`supabase db push --dry-run --linked --skip-vault` before applying any forward
migration. Never reset a linked production database.

GitHub Actions runs the clean local Supabase rebuild, transactional SQL tests
and Deno check. Local Docker installation is optional. The SQL test runner
rolls back its fixtures. Production checks use read-only queries through MCP.

Before promoting a frontend release, confirm the backup and rollback plan with
the store owner. Free projects should maintain encrypted off-site logical
backups. Database backups exclude Storage objects. See
[Supabase backups](https://supabase.com/docs/guides/platform/backups).
Never commit database dumps, access tokens or service-role credentials.

## B10 schema contracts

The client types in `src/types/database.ts` are generated from the public
schema rebuilt from the repository migrations. They describe the schema and
authenticated RPC signatures. Grants and RLS still govern access to rows and
columns. A table appearing in the types does not grant browser access.

Build a fresh isolated audit container using the process in the
`schema-contract` CI job. Then run
`pwsh -NoProfile -File scripts/run-data-sql-audit.ps1 -Container <audit-container>`
and `node scripts/check-data-schema.mjs <audit-container>`. To regenerate
after a reviewed migration, run
`node scripts/generate-data-schema-types.mjs <audit-container> --write`, review
the diff, and run the checker and application tests. Both commands require a
network-disabled, tmpfs-only audit container. The generator supports the
current scalar, array, JSON and table-row types. New views, enums, domains or
composite types require explicit generator support.

Only functions executable by `authenticated` are included in the browser
RPC contract. `has_app_role` is an authenticated policy helper. The following
remain outside the browser contract

- `admin_assert_account_access`, `admin_update_profile` and
  `resolve_admin_user_failure` are service-role account operations.
- `_purchase_operation_replay` is an internal retry helper.
- `complete_sale`, `create_return`, `receive_stock`,
  `create_purchase_invoice`, `create_purchase_return`,
  `delete_purchase_return` and the three-argument `adjust_stock` overload
  have no authenticated execute grant in the migration schema.
- Trigger functions `capture_sale_item_snapshot`,
  `guard_purchase_order_status`, `handle_new_user`,
  `record_settled_consignment_return`, `set_sales_business_day`,
  `sync_exchange_rate_prices` and `sync_profile_email` run through triggers.

PostgreSQL does not record RPC argument nullability. The generator permits null
for the cursor and product-ID arguments used by the client. Review this list
when changing those RPCs. See [Supabase type generation](https://supabase.com/docs/guides/api/rest/generating-types)
and [B10 verification](../docs/database-contract-b10.ar.md).

## Settings validation and account pagination

The hosted Casa Nova project received `20261224105753_settings_validation.sql`.
The `manage-users` Edge Function is active at version 8 with JWT verification
enabled. The new `users-page` action remains restricted to active administrators.
The existing `users` action is retained for older clients.

The migration and permission checks passed in an isolated PostgreSQL container.
The hosted function body and grants were checked after deployment. Authenticated
end-to-end account management on the hosted project was not exercised with real
accounts.
