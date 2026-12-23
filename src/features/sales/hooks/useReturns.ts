import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import type { ReturnRecord } from '@/types/sales';
import { z } from 'zod';
import { returnRecordSchema } from '@/types/schemas';
import { fetchAllKeysetPages } from '@/lib/keyset-pagination';
import { createdAtCursorFilter } from '@/lib/created-at-pagination';

export interface ReturnWithOrder extends ReturnRecord {
  sales_orders: { order_date: string } | null;
}

export const useReturns = () => {
  return useQuery({
    queryKey: ['returns'],
    queryFn: async () => {
      return fetchAllKeysetPages(async (cursor, size) => {
        let query = supabase
          .from('returns')
          .select('*, sales_orders(order_date)')
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(size);
        if (cursor) query = query.or(createdAtCursorFilter(cursor));
        const { data, error } = await withTimeout(query, DEFAULT_TIMEOUT_MS, 'Fetch returns');
        if (error) throw new Error(error.message);
        return returnRecordSchema.extend({
          refund_usd: z.coerce.number().finite().nonnegative().nullable(),
          refund_syp: z.coerce.number().finite().nonnegative().nullable(),
          sales_orders: z.object({ order_date: z.string() }).nullable(),
        }).array().parse(data);
      }, row => row.created_at, 500);
    },
  });
};
