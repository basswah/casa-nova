import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { withTimeout, HEAVY_TIMEOUT_MS } from '@/lib/supabase-utils';
import { fetchProductCatalog } from '../services/product-pages';
import type { Product, NewProduct, UpdateProduct } from '@/types/inventory';
import { useSettings } from '@/features/settings/hooks/useSettingsQuery';
import { usdToSyp } from '@/lib/currency';
import { catalogUpdateSchema } from '../services/catalog';

export const useProducts = () => {
  const settings = useSettings();
  const exchangeRate = settings.data?.exchangeRate ?? 0;
  const query = useQuery({
    queryKey: ['products'],
    enabled: settings.data !== undefined,
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
    queryFn: async () => {
      return await fetchProductCatalog('manager') as Product[];
    },
    select: (products) => products.map(product => ({
      ...product,
      price_syp: usdToSyp(product.price_usd, exchangeRate),
      cost_syp: usdToSyp(product.cost_usd, exchangeRate),
    })),
  });
  return { ...query, isLoading: settings.isLoading || query.isLoading, error: settings.error ?? query.error };
};

export const useCreateProduct = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: NewProduct): Promise<Pick<Product, 'id' | 'name'>> => {
      const { data, error } = await withTimeout(
        supabase.from('products').insert(payload).select('id, name').single(),
        HEAVY_TIMEOUT_MS,
        'Create product',
      );
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['pos-products'] });
    },
  });
};

export const useUpdateProduct = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: UpdateProduct }) => {
      const { error } = await withTimeout(
        supabase.from('products').update(catalogUpdateSchema.parse(payload)).eq('id', id),
        HEAVY_TIMEOUT_MS,
        'Update product',
      );
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['pos-products'] });
    },
  });
};

export const useDeleteProduct = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await withTimeout(
        supabase.from('products').update({ archived_at: new Date().toISOString() }).eq('id', id),
        HEAVY_TIMEOUT_MS,
        'Archive product',
      );
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['pos-products'] });
    },
  });
};

export const useRestoreProduct = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await withTimeout(
        supabase.from('products').update({ archived_at: null }).eq('id', id),
        HEAVY_TIMEOUT_MS,
        'Restore product',
      );
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['pos-products'] });
    },
  });
};
