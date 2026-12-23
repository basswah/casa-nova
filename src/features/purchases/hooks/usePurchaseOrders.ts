import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { toArray, toSingle, withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { purchaseOrderSchema } from '@/types/schemas';
import type { PurchaseOrder } from '@/types/purchases';
import { fetchAllKeysetPages } from '@/lib/keyset-pagination';
import { createdAtCursorFilter } from '@/lib/created-at-pagination';

export const usePurchaseOrders = () => {
  return useQuery({
    queryKey: ['purchase-orders'],
    queryFn: async () => {
      return fetchAllKeysetPages(async (cursor, size) => {
        let query = supabase
          .from('purchase_orders')
          .select(`
            *,
            supplier:supplier_id (id, name, contact_info, created_at)
          `)
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(size);
        if (cursor) query = query.or(createdAtCursorFilter(cursor));
        const { data, error } = await withTimeout(query, DEFAULT_TIMEOUT_MS, 'Fetch purchase orders');
        if (error) throw new Error(error.message);
        return toArray(data, purchaseOrderSchema) as PurchaseOrder[];
      }, row => row.created_at, 500);
    },
  });
};

export const usePurchaseOrder = (id: string | null) => {
  return useQuery({
    queryKey: ['purchase-order', id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await withTimeout(
        supabase
          .from('purchase_orders')
          .select(`
            *,
            supplier:supplier_id (id, name, contact_info, created_at)
          `)
          .eq('id', id!)
          .maybeSingle(),
        DEFAULT_TIMEOUT_MS,
        'Fetch purchase order',
      );
      if (error) throw new Error(error.message);
      return data === null ? null : toSingle(data, purchaseOrderSchema) as PurchaseOrder;
    },
  });
};
