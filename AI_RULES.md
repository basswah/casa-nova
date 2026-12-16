# Casa Nova — Project Engineering Rules

## Project and stack

Casa Nova is an internal POS and inventory system. The app uses React, Vite, strict TypeScript, Tailwind CSS v4, TanStack React Query, Zustand, and Supabase. Preserve the current feature boundaries and support for Arabic, English, USD, and SYP when changing their shared flows.

## Architecture and types

- Organize code by feature under `src/features/`. Keep page composition in `src/pages/`. Use the `@/` alias for absolute imports within `src`.
- React Query owns fetched data, mutations, and cache invalidation. Zustand slices own shared client state such as session and layout state. Keep screen-only state local.
- Place reusable business logic in feature services. Use PostgreSQL RPCs for business operations that must commit across multiple writes. Components call the feature hooks and render pending, success, and error states.
- Use type-only imports for TypeScript types. Keep shared domain types under `src/types/` and feature-only types near their consumers.
- Regenerate or reconcile `src/types/database.ts` against the migrated schema when changing tables or RPCs. Use typed inputs and validate critical responses. Treat malformed financial and inventory responses as errors. Keep unsafe casts out of business writes.
- Use Tailwind v4 CSS-first configuration and the design tokens in `src/index.css`. Reuse existing components and patterns where they fit the change.

## Stock, money, and permissions

- Commit inventory movements and their corresponding documents together. Use transaction-scoped validation and row locks where the operation depends on current stock. Catalog field edits must preserve the current quantity.
- Treat transport failures and in-band business failures as distinct outcomes. For retryable business writes, retain the same operation ID across retries and resolve an uncertain result before allowing a new operation.
- Keep transaction-time prices and costs available for historical reporting. Preserve historical records during product retirement. Document and test units, currency precision, rounding, store-day boundaries, and return effects when changing them.
- Use active profiles, role checks, grants, and RLS to authorize data access. UI route guards support navigation. Verify affected roles and grants when adding or changing RPCs. Keep service-role credentials server-side.
- Add forward migrations for schema changes. Follow the migration-history and deployment notes in [supabase/SECURITY.md](supabase/SECURITY.md). Verify new migrations and permissions on a disposable database before deploying to a hosted environment.

## Verification and delivery

- Check the normal UI entry point and the application/database boundary affected by the change. Add focused regression cases for business failures, partial writes, retries, or concurrent edits when those risks apply.
- Run the relevant tests and the build and lint checks when applicable. Record actual results and any environment-dependent verification still pending.
- Resolve reversible implementation details from the existing code and document assumptions that affect behavior. Clarify a decision when the available evidence cannot determine a consequential business rule or authorization.
