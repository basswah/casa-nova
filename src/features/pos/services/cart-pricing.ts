import type { CartItem } from '@/types/pos';
import { priceDiscountedLines } from '@/lib/pricing';

export const cartBaseItems = (items: CartItem[]) => items.map(item => ({
  product_id: item.product.id,
  quantity: item.quantity,
  unit_price_usd: item.customPriceUsd ?? item.product.price_usd,
  unit_price_syp: item.customPriceSyp ?? item.product.price_syp,
}));

export const priceCart = (items: CartItem[], discount: number) => priceDiscountedLines(cartBaseItems(items), discount);
