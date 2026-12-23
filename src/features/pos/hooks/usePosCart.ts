import { useState, useCallback, useMemo } from 'react';
import type { CartItem, PosProduct } from '@/types/pos';
import { usdToSyp } from '@/lib/currency';

const effectivePriceUsd = (item: CartItem) => item.customPriceUsd ?? item.product.price_usd;
const effectivePriceSyp = (item: CartItem) => item.customPriceSyp ?? item.product.price_syp;

export const usePosCart = (products?: PosProduct[], exchangeRate?: number) => {
  const [storedItems, setItems] = useState<CartItem[]>([]);
  const items = useMemo(() => storedItems.map(item => {
    const product = products?.find(current => current.id === item.product.id) ?? item.product;
    const current = { ...item, product };
    if (exchangeRate && Number.isFinite(exchangeRate) && exchangeRate > 0) {
      current.product = { ...product, price_syp: usdToSyp(product.price_usd, exchangeRate) };
      if (item.customPriceCurrency === 'usd' && item.customPriceUsd !== undefined) {
        return { ...current, customPriceSyp: usdToSyp(item.customPriceUsd, exchangeRate) };
      }
      if (item.customPriceCurrency === 'syp' && item.customPriceSyp !== undefined) {
        return { ...current, customPriceUsd: Number((item.customPriceSyp / exchangeRate).toFixed(2)) };
      }
    }
    return current;
  }), [storedItems, products, exchangeRate]);

  const addToCart = useCallback((product: PosProduct, quantity: number = 1) => {
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > product.quantity) return;
    setItems((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        const newQty = existing.quantity + quantity;
        if (newQty > product.quantity) return prev;
        return prev.map((i) =>
          i.product.id === product.id ? { ...i, quantity: newQty } : i
        );
      }
      return [...prev, { product, quantity }];
    });
  }, []);

  const updateQuantity = useCallback((productId: string, quantity: number) => {
    if (!Number.isInteger(quantity)) return;
    setItems((prev) => {
      if (quantity <= 0) {
        return prev.filter((i) => i.product.id !== productId);
      }
      return prev.map((i) =>
        i.product.id === productId && quantity <= (products?.find(product => product.id === productId)?.quantity ?? i.product.quantity)
          ? { ...i, quantity } : i
      );
    });
  }, [products]);

  const updateCustomPrice = useCallback((productId: string, field: 'usd' | 'syp', value: number, updateCurrency: boolean = true) => {
    if (!Number.isFinite(value) || value <= 0) return;
    setItems((prev) =>
      prev.map((item) => {
        if (item.product.id !== productId) return item;
        if (field === 'usd') return { ...item, customPriceUsd: value, ...(updateCurrency ? { customPriceCurrency: 'usd' } : {}) };
        return { ...item, customPriceSyp: value, ...(updateCurrency ? { customPriceCurrency: 'syp' } : {}) };
      })
    );
  }, []);

  const removeFromCart = useCallback((productId: string) => {
    setItems((prev) => prev.filter((i) => i.product.id !== productId));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const totals = useMemo(() => {
    const totalUsd = items.reduce(
      (sum, i) => sum + effectivePriceUsd(i) * i.quantity,
      0
    );
    const totalSyp = items.reduce(
      (sum, i) => sum + effectivePriceSyp(i) * i.quantity,
      0
    );
    return { totalUsd, totalSyp };
  }, [items]);

  return {
    items,
    addToCart,
    updateQuantity,
    updateCustomPrice,
    removeFromCart,
    clearCart,
    ...totals,
  };
};
