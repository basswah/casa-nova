import { z } from 'zod';

const draftSchema = z.object({
  sku: z.string(),
  values: z.object({
    name: z.string(),
    category_id: z.string().nullable().optional(),
    price_usd: z.number().optional(),
    cost_usd: z.number().optional(),
    quantity: z.number().optional(),
    is_consignment: z.boolean().optional(),
    supplier_id: z.string().nullable().optional(),
  }),
  imageNeedsReselection: z.boolean().optional(),
});

export type ProductDraft = z.infer<typeof draftSchema>;
const draftKey = (userId: string) => `casa-nova:product-draft:v1:${userId}`;

export function readProductDraft(userId: string | null): ProductDraft | null {
  if (!userId) return null;
  try {
    const raw = sessionStorage.getItem(draftKey(userId));
    if (!raw) return null;
    const parsed = draftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch { return null; }
}

export function writeProductDraft(userId: string | null, draft: ProductDraft): void {
  if (!userId) return;
  try { sessionStorage.setItem(draftKey(userId), JSON.stringify(draft)); } catch { /* Storage may be unavailable. */ }
}

export function clearProductDraft(userId: string | null): void {
  if (!userId) return;
  try { sessionStorage.removeItem(draftKey(userId)); } catch { /* Storage may be unavailable. */ }
}
