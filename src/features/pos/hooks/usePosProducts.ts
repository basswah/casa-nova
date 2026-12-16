import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { toArray, withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { posProductSchema } from '@/types/schemas';
import type { PosProduct } from '@/types/pos';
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
      const { data, error } = await withTimeout(
        supabase
          .from('products')
          .select('id, name, sku, image_url, price_usd, price_syp, quantity, is_consignment')
          .is('archived_at', null)
          .gt('quantity', 0),
        DEFAULT_TIMEOUT_MS,
        'Fetch POS products',
      );
      if (error) throw new Error(error.message);
      return toArray(data, posProductSchema) as PosProduct[];
    },
    select: (products) => products.map(product => ({
      ...product,
      price_syp: usdToSyp(product.price_usd, exchangeRate),
    })),
  });
  return { ...query, isLoading: settings.isLoading || query.isLoading, error: settings.error ?? query.error };
};
