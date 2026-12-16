import { describe, expect, it } from 'vitest';
import { priceDiscountedLines } from '@/lib/pricing';

describe('priceDiscountedLines', () => {
  it('applies discount to line totals and makes displayed totals equal saved line totals', () => {
    const result = priceDiscountedLines([
      { product_id: 'p1', quantity: 100, unit_price_usd: 1.01, unit_price_syp: 147 },
    ], 10);

    expect(result.totalUsd).toBe(90.9);
    expect(result.totalSyp).toBe(13230);
    expect(result.items[0].unit_price_usd * 100).toBeCloseTo(result.totalUsd, 6);
    expect(result.items[0].unit_price_syp * 100).toBeCloseTo(result.totalSyp, 6);
  });

  it('distributes rounding cents deterministically across lines', () => {
    const result = priceDiscountedLines([
      { product_id: 'a', quantity: 1, unit_price_usd: 0.05, unit_price_syp: 1 },
      { product_id: 'b', quantity: 1, unit_price_usd: 0.05, unit_price_syp: 1 },
      { product_id: 'c', quantity: 1, unit_price_usd: 0.05, unit_price_syp: 1 },
    ], 10);

    expect(result.totalUsd).toBe(0.14);
    expect(result.totalSyp).toBe(3);
    expect(result.items.reduce((sum, item) => sum + item.unit_price_usd * item.quantity, 0)).toBeCloseTo(result.totalUsd, 6);
  });
});
