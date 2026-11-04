import { supabase } from '@/lib/supabase';
import { toArray, withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { salesOrderSchema, purchaseOrderSchema } from '@/types/schemas';
import { LOW_STOCK_THRESHOLD } from '@/lib/constants';
import type { DashboardData } from '@/types/dashboard';
import type { SalesOrder } from '@/types/sales';
import type { PurchaseOrder } from '@/types/purchases';

const fetchTodayTotals = async () => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  let offset = 0;
  let todaySalesUsd = 0;
  let todaySalesSyp = 0;

  // Read every page: Supabase limits the number of rows in a single response.
  for (;;) {
    const { data, count, error } = await withTimeout(
      supabase.from('sales_orders')
        .select('total_usd, total_syp', { count: 'exact' })
        .eq('status', 'completed')
        .gte('created_at', start.toISOString())
        .lt('created_at', end.toISOString())
        .order('id')
        .range(offset, offset + 499),
      DEFAULT_TIMEOUT_MS, 'Dashboard daily sales',
    );
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    for (const row of rows) {
      todaySalesUsd += Number(row.total_usd) || 0;
      todaySalesSyp += Number(row.total_syp) || 0;
    }
    offset += rows.length;
    if (count !== null && offset >= count) break;
    if (rows.length === 0) {
      if (count !== null && offset < count) throw new Error('Incomplete dashboard sales data');
      break;
    }
  }
  return { todaySalesUsd, todaySalesSyp, todaySalesCount: offset };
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
    withTimeout(supabase.from('products').select('id', { count: 'exact', head: true })),
    withTimeout(supabase.from('products').select('id', { count: 'exact', head: true })
      .lte('quantity', LOW_STOCK_THRESHOLD)),
    withTimeout(supabase.from('sales_orders').select('*')
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(5)),
    withTimeout(supabase.from('purchase_orders').select('*')
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(5)),
  ]);

  for (const error of [productsError, lowStockError, recentSalesError, recentPOsError]) {
    if (error) throw new Error(error.message);
  }
  return {
    ...totals,
    totalProducts: totalProducts ?? 0,
    lowStockCount: lowStockCount ?? 0,
    recentSales: toArray(recentSales, salesOrderSchema) as SalesOrder[],
    recentPurchaseOrders: toArray(recentPOs, purchaseOrderSchema) as PurchaseOrder[],
  };
};
