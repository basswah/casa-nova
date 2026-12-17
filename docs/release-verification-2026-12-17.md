# Release verification

- Production `main` contains the phase-three release. The hosted report and audit migrations were applied and verified with rolled-back fixtures. `manage-users` is active at version 6 with JWT verification enabled.
- The deployed Vercel application bundle matched the local production build. An unauthenticated Edge request returned 401 and the production origin passed CORS preflight.
- The purchase retry and stock adjustment follow-up is on `codex/pos-phase-two`. Its SQL migration must be applied before merging or deploying the client. [CI run](https://github.com/basswah/casa-nova/actions/runs/50040841782) passed application, clean database replay, SQL regression and Deno checks.
- A read-only reconciliation of hosted data found one received invoice in the last 100, zero invoice total mismatches, zero returns without an invoice and zero negative-stock products. Physical stock and supplier evidence still require store records.
- After applying the migration, verify hosted objects, deploy the follow-up client and compare its bundle with production. Monitor operational errors during the first store cycle. Historical migration ledger baselining remains necessary before using `supabase db push`.
