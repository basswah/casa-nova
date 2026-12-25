import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchAllSettings, saveSettings, type SettingsWrite } from '@/features/settings/services/api';
import { useRetryableOperation } from '@/lib/use-retryable-operation';
import { withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { parseExchangeRate } from '@/lib/currency';
import { supabase } from '@/lib/supabase';

interface SettingsMap {
  exchangeRate: number;
  storeName: string;
  storeAddress: string;
}

const toSettingsMap = (): Promise<SettingsMap> =>
  withTimeout(
    fetchAllSettings().then((settings) => {
      const map = Object.fromEntries(settings.map((s) => [s.key, s.value]));
      return {
        exchangeRate: parseExchangeRate(map.exchange_rate),
        storeName: map.store_name ?? '',
        storeAddress: map.store_address ?? '',
      };
    }),
    DEFAULT_TIMEOUT_MS,
    'Settings fetch'
  );

export const useSettings = () =>
  useQuery<SettingsMap>({
    queryKey: ['settings'],
    queryFn: toSettingsMap,
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });

export const useCatalogRepriceImpact = (enabled: boolean) => useQuery({
  queryKey: ['settings', 'catalog-reprice-count'],
  enabled,
  staleTime: 0,
  queryFn: async () => {
    const { count, error } = await withTimeout(
      supabase.from('products').select('id', { count: 'exact', head: true }),
      DEFAULT_TIMEOUT_MS, 'Catalog count',
    );
    if (error || count === null) throw new Error('Catalog count unavailable');
    return count;
  },
});

export const useUpdateExchangeRate = () => {
  const qc = useQueryClient();
  const retryable = useRetryableOperation('settings_write');
  return useMutation({
    mutationFn: ({ rate, expected }: { rate: number; expected: number }) => {
      const input: SettingsWrite = { values: { exchange_rate: String(rate) }, expected: { exchange_rate: String(expected) } };
      return retryable(input, id => saveSettings(id, input));
    },
    // Refresh on errors too: a network timeout may occur after the server commits.
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: ['settings'] }),
      qc.invalidateQueries({ queryKey: ['products'] }),
      qc.invalidateQueries({ queryKey: ['pos-products'] }),
      qc.invalidateQueries({ queryKey: ['consignment-sales'] }),
    ]),
  });
};

export const useUpdateStoreInfo = () => {
  const qc = useQueryClient();
  const retryable = useRetryableOperation('settings_write');
  return useMutation({
    mutationFn: ({ name, address, expectedName, expectedAddress }: { name: string; address: string; expectedName: string; expectedAddress: string }) => {
      const input: SettingsWrite = { values: { store_name: name, store_address: address }, expected: { store_name: expectedName, store_address: expectedAddress } };
      return retryable(input, id => saveSettings(id, input));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['settings'] }),
  });
};
