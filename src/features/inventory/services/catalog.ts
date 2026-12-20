import { z } from 'zod';

// Strip fields outside the catalog contract even when a caller supplies a full product.
export const catalogUpdateSchema = z.object({
  name: z.string().optional(),
  sku: z.string().nullable().optional(),
  image_url: z.string().nullable().optional(),
  category_id: z.string().nullable().optional(),
  price_usd: z.number().optional(),
  price_syp: z.number().optional(),
  cost_usd: z.number().optional(),
  cost_syp: z.number().optional(),
  is_consignment: z.boolean().optional(),
  supplier_id: z.string().nullable().optional(),
  archived_at: z.string().nullable().optional(),
});
