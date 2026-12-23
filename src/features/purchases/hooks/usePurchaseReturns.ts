import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { toArray, toSingle, withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { purchaseReturnSchema } from '@/types/schemas';
import { createPurchaseReturn, deletePurchaseReturn } from '../services/stock';
import type { NewPurchaseReturn, PurchaseReturn } from '@/types/purchases';
import { useRetryableOperation } from '@/lib/use-retryable-operation';
import { fetchAllKeysetPages } from '@/lib/keyset-pagination';
import { createdAtCursorFilter } from '@/lib/created-at-pagination';
import { invalidateBusinessQueries } from '@/lib/invalidate-business-queries';

export const usePurchaseReturns = () => {
  return useQuery({
    queryKey: ['purchase-returns'],
    queryFn: async () => {
      return fetchAllKeysetPages(async (cursor, size) => {
        let query = supabase
          .from('purchase_returns')
          .select(`
            *,
            product:products(id, name),
            purchase_order:purchase_orders(id, order_date)
          `)
          .is('voided_at', null)
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(size);
        if (cursor) query = query.or(createdAtCursorFilter(cursor));
        const { data, error } = await withTimeout(query, DEFAULT_TIMEOUT_MS, 'Fetch purchase returns');
        if (error) throw new Error(error.message);
        return toArray(data, purchaseReturnSchema) as PurchaseReturn[];
      }, row => row.created_at, 500);
    },
  });
};

export const useCreatePurchaseReturn = () => {
  const qc = useQueryClient();
  const retryable = useRetryableOperation('purchase_return');
  return useMutation({
    mutationFn: async (payload: NewPurchaseReturn) => {
      const data = await retryable(payload, id => createPurchaseReturn(id, payload));
      return toSingle(data, purchaseReturnSchema);
    },
    onSuccess: () => { void invalidateBusinessQueries(qc, 'purchase_return'); },
  });
};

export const useDeletePurchaseReturn = () => {
  const qc = useQueryClient();
  const retryable = useRetryableOperation('purchase_return_void');
  return useMutation({
    mutationFn: async (ret: PurchaseReturn) => {
      await retryable(ret.id, id => deletePurchaseReturn(id, ret.id));
    },
    onSuccess: () => { void invalidateBusinessQueries(qc, 'purchase_return_void'); },
  });
};
