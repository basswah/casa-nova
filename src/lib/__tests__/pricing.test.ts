import { describe, expect, it } from 'vitest';
import { priceDiscountedLines, pricePurchaseLine } from '@/lib/pricing';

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
    expect(result.totalSyp).toBe(2.7);
    expect(result.items.reduce((sum, item) => sum + item.unit_price_usd * item.quantity, 0)).toBeCloseTo(result.totalUsd, 6);
  });

  it('retains fractional lira in stored line totals', () => {
    const result = priceDiscountedLines([
      { product_id: 'a', quantity: 3, unit_price_usd: 1, unit_price_syp: 1.4 },
    ], 0);
    expect(result.items[0].line_total_syp).toBe(4.2);
    expect(result.totalSyp).toBe(4.2);
  });

  it('derives displayed totals from the six-decimal sale unit prices', () => {
    const result = priceDiscountedLines([
      { product_id: 'a', quantity: 30000, unit_price_usd: 0.01, unit_price_syp: 1 },
    ], 33.333);
    const line = result.items[0];
    expect(line.line_total_usd).toBe(Math.round(line.unit_price_usd * line.quantity * 100) / 100);
    expect(line.line_total_syp).toBe(Math.round(line.unit_price_syp * line.quantity * 100) / 100);
    expect(result.totalUsd).toBe(line.line_total_usd);
  });
});

describe('purchase line pricing', () => {
  it('rounds the stored unit price before multiplying by quantity', () => {
    expect(pricePurchaseLine(3, 1, 10.075)).toMatchObject({
      unit_price_usd: 1, unit_price_syp: 10.08, line_total_usd: 3, line_total_syp: 30.24,
    });
    expect(pricePurchaseLine(3, 0.01, 12550)).toMatchObject({
      unit_price_syp: 125.5, line_total_syp: 376.5,
    });
  });

  it('rejects invalid quantities, prices and rates', () => {
    expect(pricePurchaseLine(1.5, 1, 1)).toBeNull();
    expect(pricePurchaseLine(1, NaN, 1)).toBeNull();
    expect(pricePurchaseLine(1, 0, 10000)).toBeNull();
    expect(pricePurchaseLine(1, 1, 0)).toBeNull();
  });
});
