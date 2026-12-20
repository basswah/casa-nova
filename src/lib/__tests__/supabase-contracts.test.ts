import { describe, expect, it } from 'vitest';
import { toArray, toSingle } from '../supabase-utils';
import { posProductSchema } from '@/types/schemas';

const product = {
  id: 'p1', name: 'Tea', sku: null, price_usd: 2, price_syp: 2000,
  quantity: 3, is_consignment: false,
};

describe('financial and inventory response contracts', () => {
  it('rejects malformed rows and containers instead of exposing raw data', () => {
    expect(() => toArray([{ ...product, quantity: -1 }], posProductSchema)).toThrow();
    expect(() => toArray({ ...product }, posProductSchema)).toThrow();
    expect(() => toSingle({ ...product, price_usd: '' }, posProductSchema)).toThrow();
    expect(() => toSingle({ ...product, price_syp: Infinity }, posProductSchema)).toThrow();
  });

  it('accepts numeric database strings and zero stock', () => {
    expect(toSingle({ ...product, price_usd: '2.50', quantity: 0 }, posProductSchema))
      .toMatchObject({ price_usd: 2.5, quantity: 0 });
  });
});
