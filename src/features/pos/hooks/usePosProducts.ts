import { useQuery } from '@tanstack/react-query';
import type { PosProduct } from '@/types/pos';
import { fetchProductCatalog } from '@/features/inventory/services/product-pages';
import { useSettings } from '@/features/settings/hooks/useSettingsQuery';
import { usdToSyp } from '@/lib/currency';

export const usePosProducts = () => {
  const settings = useSettings();
  const exchangeRate = settings.data?.exchangeRate ?? 0;
  const query = useQuery({
    queryKey: ['pos-products'],
    enabled: settings.data !== undefined,
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
    queryFn: async () => {
      const products = await fetchProductCatalog('pos');
      return products.map(product => ({ ...product, sku: product.sku ?? null })) satisfies PosProduct[];
    },
    select: (products) => products.map(product => ({
      ...product,
      price_syp: exchangeRate > 0 ? usdToSyp(product.price_usd, exchangeRate) : product.price_syp,
    })),
  });
  return { ...query, isLoading: settings.isLoading || query.isLoading, error: settings.error ?? query.error,
    retry: () => settings.error ? settings.refetch() : query.refetch() };
};
