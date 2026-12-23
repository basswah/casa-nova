import { describe, expect, it } from 'vitest';
import { productSchema } from '../productSchema';

const product = { name: 'Tea', price_usd: 2, cost_usd: 1, quantity: 3 };

describe('product validation', () => {
  it('rejects zero sale prices while allowing unknown cost to be zero', () => {
    expect(productSchema.safeParse({ ...product, price_usd: 0 }).success).toBe(false);
    expect(productSchema.safeParse({ ...product, cost_usd: 0 }).success).toBe(true);
  });
  it('requires a supplier for consignment products', () => {
    const result = productSchema.safeParse({ ...product, is_consignment: true, supplier_id: null });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0].path).toEqual(['supplier_id']);
  });
  it('preserves defaults and trims the product name', () => {
    expect(productSchema.parse({ ...product, name: ' Tea ' }))
      .toMatchObject({ name: 'Tea', is_consignment: false });
  });

  it('reports invalid numeric inputs and rejects negative stock', () => {
    const result = productSchema.safeParse({ ...product, price_usd: '2', quantity: -1 });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(expect.arrayContaining([
        expect.objectContaining({ path: ['price_usd'], message: 'Must be a number' }),
        expect.objectContaining({ path: ['quantity'], message: 'Must be >= 0' }),
      ]));
    }
  });
});
