import { describe, expect, it } from 'vitest';
import { priceCart } from './cart-pricing';
import type { CartItem } from '@/types/pos';

describe('cart pricing', () => {
  it('uses custom unit prices and discounts for both currencies', () => {
    const items: CartItem[] = [{ product: {
      id: 'p', name: 'Lamp', sku: null, price_usd: 20, price_syp: 2000,
      quantity: 5, is_consignment: false,
    }, quantity: 2, customPriceUsd: 10, customPriceSyp: 1000 }];
    const result = priceCart(items, 10);
    expect(result.totalUsd).toBe(18);
    expect(result.totalSyp).toBe(1800);
  });
});
