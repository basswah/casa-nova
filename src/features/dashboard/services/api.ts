import { supabase } from '@/lib/supabase';
import { toArray, withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { salesOrderSchema, purchaseOrderSchema } from '@/types/schemas';
import { LOW_STOCK_THRESHOLD } from '@/lib/constants';
import type { DashboardData } from '@/types/dashboard';
import type { SalesOrder } from '@/types/sales';
import type { PurchaseOrder } from '@/types/purchases';
import { formatStoreDate } from '@/lib/store-day';
import { z } from 'zod';

const monetaryTotal = z.union([z.number(), z.string().regex(/^\d+(?:\.\d+)?$/)])
  .transform(Number).pipe(z.number().finite().nonnegative());

export const dailySaleSchema = z.object({
  id: z.string().min(1),
  total_usd: monetaryTotal,
  total_syp: monetaryTotal,
});

const fetchTodayTotals = async () => {
  const storeDate = formatStoreDate();
  let count = 0;
  let cursor: string | null = null;
  let todaySalesUsd = 0;
  let todaySalesSyp = 0;

  // Read every page: Supabase limits the number of rows in a single response.
  for (;;) {
    let query = supabase.from('sales_orders')
        .select('id, total_usd, total_syp')
        .eq('status', 'completed')
        .eq('business_date', storeDate)
        .order('id')
        .limit(500);
    if (cursor) query = query.gt('id', cursor);
    const { data, error } = await withTimeout(
      query,
      DEFAULT_TIMEOUT_MS, 'Dashboard daily sales',
    );
    if (error) throw new Error(error.message);
    const rows = dailySaleSchema.array().parse(data);
    for (const row of rows) {
      todaySalesUsd += row.total_usd;
      todaySalesSyp += row.total_syp;
    }
    count += rows.length;
    if (rows.length < 500) break;
    const next = rows[rows.length - 1].id;
    if (next === cursor) throw new Error('Dashboard sales cursor did not advance');
    cursor = next;
  }
  return { todaySalesUsd, todaySalesSyp, todaySalesCount: count };
};

export const fetchDashboardData = async (): Promise<DashboardData> => {
  const [
    totals,
    { count: totalProducts, error: productsError },
    { count: lowStockCount, error: lowStockError },
    { data: recentSales, error: recentSalesError },
    { data: recentPOs, error: recentPOsError },
  ] = await Promise.all([
    fetchTodayTotals(),
    withTimeout(supabase.from('products').select('id', { count: 'exact', head: true }).is('archived_at', null)),
    withTimeout(supabase.from('products').select('id', { count: 'exact', head: true })
      .is('archived_at', null)
      .lte('quantity', LOW_STOCK_THRESHOLD)),
    withTimeout(supabase.from('sales_orders').select('*')
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(5)),
    withTimeout(supabase.from('purchase_orders').select('*')
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(5)),
  ]);

  for (const error of [productsError, lowStockError, recentSalesError, recentPOsError]) {
    if (error) throw new Error(error.message);
  }
  if (totalProducts === null || lowStockCount === null) throw new Error('Missing inventory count');
  return {
    ...totals,
    totalProducts: totalProducts ?? 0,
    lowStockCount: lowStockCount ?? 0,
    recentSales: toArray(recentSales, salesOrderSchema) as SalesOrder[],
    recentPurchaseOrders: toArray(recentPOs, purchaseOrderSchema) as PurchaseOrder[],
  };
};
