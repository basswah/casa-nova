# Casa Nova POS — Design system

Source: Casa Nova Brand Guide, v1.0 (2026), adapted for an internal retail POS. `src/index.css` defines the production tokens. Use Tailwind v4 utilities and existing feature components.

## Brand palette

| Brand color | Hex | Role |
| --- | --- | --- |
| Petrol | `#063D39` | Primary light-mode action, branded surfaces |
| Warm ivory | `#F5EBDD` | Light canvas, dark text on brand surfaces |
| Charcoal | `#191919` | Dark canvas, light-mode text |
| Champagne | `#C6A46A` | Brand symbol, dark-mode action, restrained details |
| White | `#FFFFFF` | Light cards and text on petrol actions |

## Theme roles

| Utility token | Dark | Light |
| --- | --- | --- |
| `brand-black` (canvas) | `#191919` | `#F5EBDD` |
| `brand-dark` (surface) | `#242927` | `#FFFFFF` |
| `brand-surface-hover` | `#313A36` | `#F2E9DA` |
| `brand-light` (foreground) | `#F5EBDD` | `#191919` |
| `brand-muted` | `#BABDB3` | `#5D625B` |
| `brand-accent` | `#C6A46A` | `#063D39` |
| `brand-on-accent` | `#191919` | `#FFFFFF` |
| `brand-border` | `#48544E` | `#B4B5A7` |

Dark remains the default. The `brand-accent` and `brand-on-accent` pair must travel together. Champagne on ivory has low contrast, so light-mode text and interactive controls use petrol. Fixed brand colors are available as `brand-petrol`, `brand-ivory`, and `brand-champagne` for branded surfaces.

Functional text uses `status-danger`, `status-success`, `status-warning`, and `status-info` with theme-specific values. Status text and icons identify a state alongside color. Background, border, surface, hover and floating shadow tokens are defined centrally.

## Typography

Lama Sans Standard is the shared family for Arabic, English, prices and codes. Local WOFF files provide weights 400 (body), 500 (labels), 600 (section titles and buttons), and 700 (page titles and totals). Font fallback is Tahoma, Arial, sans-serif. Use tabular figures for financial data and explicit LTR direction for codes/currency when needed. Arabic uses normal letter spacing.

The local fonts came from the installed Lama Sans family on the project owner's workstation. Their font embedding flags permit embedding. The brand guide lists the [designer](https://www.behance.net/gallery/133364799/Lama-Sans-Typeface) and [commercial-use download](https://fontesk.com/lama-sans-typeface/).

| Element | Typical size |
| --- | --- |
| Page title | 24–32px, 700 |
| Section title | 18–22px, 600 |
| Body / button | 14–16px, 400–600 |
| Data / label | 12–14px, 400–500 |
| Major totals | 24–32px, 700, tabular figures |

## Components and visual behavior

- Use solid theme surfaces for cards and fields, with 8–12px control corners and 12–16px panel corners. Use soft shadows for floating elements and restrained hover elevation.
- Primary actions use `bg-brand-accent text-brand-on-accent`. Secondary actions use a surface, border and accent/foreground text. Reserve danger colors for destructive actions.
- Use readable labels, a visible focus outline, a disabled state, and loading/error feedback. Maintain keyboard, touch and bilingual operation.
- Preserve the existing roles, navigation, business workflows, data formatting, and theme preference. Prefer logical RTL spacing and explicit LTR for numeric identifiers.
- POS product cards separate product photography from names and prices. Keep the actual product image visible without exposing text to image-dependent contrast. Show stock state and a clear add action.
- Phosphor remains the icon system. Use a consistent size and stroke suited to the control.

## Brand assets

- Full gold logo on petrol: `src/assets/brand/logo-gold.svg`, supplied in the brand kit. The login panel uses the original roof motif from `slope.svg`. Avoid distorting or recoloring these assets.
- Compact mark: `public/favicon.svg`, derived from the roof and window of the supplied vector logo for navigation and browser tabs. `public/icon-maskable.svg` has a full-bleed petrol background for installation.
- The full logo is displayed at least 180px wide on the login panel. Use a compact mark where space is constrained.
- PWA manifest and browser metadata use petrol. The service worker cache version tracks the refreshed install assets.

## Verification

Validate dark/light and Arabic/English layouts, especially cashier products, checkout, data tables, settings, dialogs, mobile navigation, and keyboard focus. Run `npm run build`, `npm run lint`, `npm test`, and the relevant Playwright workflows before release.

## B09 language and visual clarity

- Use full, localized labels for transaction counts, stock and purchase states. Format calendar dates without shifting them and display timestamps on the Damascus business day.
- Use solid theme foreground tokens for essential text on cards. Verify contrast against the rendered background in both themes.
- Keep the inventory card layout and its image area. The denser desktop trial showed a small increase in visible cards and inconclusive search and edit timings.
- Keep product images and the Casa Nova mark visible in POS. Align the cart trigger and drawer to the logical end of the page in both reading directions.
- Label the SYP profit conversion as an estimate when it uses the current exchange rate. Show a dash when the rate is unavailable.

See [B09 verification and layout decisions](docs/ui-clarity-b09.ar.md).
