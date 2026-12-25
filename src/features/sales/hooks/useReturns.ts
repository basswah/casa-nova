import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import type { ReturnRecord } from '@/types/sales';
import { z } from 'zod';
import { returnRecordSchema } from '@/types/schemas';
import { fetchAllKeysetPages } from '@/lib/keyset-pagination';

export interface ReturnWithOrder extends ReturnRecord {
  sales_orders: { order_date: string } | null;
}

const refundNumeric = z.union([z.number(), z.string().regex(/^\d+(?:\.\d+)?$/)])
  .pipe(z.coerce.number<string | number>().finite().nonnegative());
const returnRowSchema = returnRecordSchema.extend({
  quantity: z.number().int().positive(),
  refund_usd: refundNumeric.nullable(),
  refund_syp: refundNumeric.nullable(),
  sales_orders: z.object({ order_date: z.string() }).nullable(),
  sales_order_items: z.object({
    product_name_snapshot: z.string().nullable(), snapshot_source: z.string().nullable().optional(),
  }).nullable().optional(),
});

export const useReturns = () => {
  return useQuery({
    queryKey: ['returns'],
    queryFn: async () => {
      const rows = await fetchAllKeysetPages(async (cursor, size) => {
        let query = supabase
          .from('returns')
          .select('*, sales_orders(order_date), sales_order_items(product_name_snapshot,snapshot_source)')
          .order('created_at', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(size);
        if (cursor?.date === '') query = query.is('created_at', null).lt('id', cursor.id);
        else if (cursor) query = query.or(`created_at.lt.${cursor.date},and(created_at.eq.${cursor.date},id.lt.${cursor.id}),created_at.is.null`);
        const { data, error } = await withTimeout(query, DEFAULT_TIMEOUT_MS, 'Fetch returns');
        if (error) throw new Error(error.message);
        return z.array(z.unknown()).parse(data).map(raw => {
          const cursorRow = z.object({ id: z.string(), created_at: z.string().nullable() }).parse(raw);
          return { ...cursorRow, raw };
        });
      }, row => row.created_at ?? '', 500);
      let invalidCount = 0;
      const records: ReturnWithOrder[] = [];
      for (const row of rows) {
        const parsed = returnRowSchema.safeParse(row.raw);
        if (!parsed.success) { invalidCount++; continue; }
        const { sales_order_items, ...record } = parsed.data;
        records.push({ ...record, product_name_snapshot: sales_order_items?.product_name_snapshot ?? null,
          snapshot_source: sales_order_items?.snapshot_source ?? null });
      }
      return { records, invalidCount };
    },
  });
};
