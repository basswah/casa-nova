import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { toArray, withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { purchaseOrderItemSchema } from '@/types/schemas';
import type { PurchaseOrderItem } from '@/types/purchases';
import { fetchAllKeysetPages } from '@/lib/keyset-pagination';
import { createdAtCursorFilter } from '@/lib/created-at-pagination';

export const usePurchaseOrderItems = (poId: string | null) => {
  return useQuery({
    queryKey: ['purchase-order-items', poId],
    enabled: !!poId,
    queryFn: async () => {
      return fetchAllKeysetPages(async (cursor, size) => {
        let query = supabase.from('purchase_order_items').select('*').eq('po_id', poId!)
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(size);
        if (cursor) query = query.or(createdAtCursorFilter(cursor));
        const { data, error } = await withTimeout(query, DEFAULT_TIMEOUT_MS, 'Fetch purchase order items');
        if (error) throw new Error(error.message);
        return toArray(data, purchaseOrderItemSchema) as PurchaseOrderItem[];
      }, row => row.created_at, 500);
    },
  });
};
