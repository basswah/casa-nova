import { useQuery } from '@tanstack/react-query';
import { fetchSalesOrderItems, fetchSalesOrders, salesOrderItemColumns } from '@/features/sales/services/api';
import { supabase } from '@/lib/supabase';
import { toArray, withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { salesOrderItemSchema } from '@/types/schemas';
import type { SalesOrder, SalesOrderItem } from '@/types/sales';

export const salesQueryKeys = {
  orders: ['sales-orders'] as const,
  orderItemsAll: ['sales-order-items'] as const,
  orderItemsBulkAll: ['sales-order-items-bulk'] as const,
  orderItems: (soId: string) => ['sales-order-items', soId] as const,
  orderItemsBulk: (soIds: string[]) => ['sales-order-items-bulk', [...soIds].sort()] as const,
};

export const useSalesOrders = () => {
  return useQuery({
    queryKey: salesQueryKeys.orders,
    queryFn: () => fetchSalesOrders() as Promise<SalesOrder[]>,
  });
};

export const useSalesOrderItems = (soId: string) => {
  return useQuery({
    queryKey: salesQueryKeys.orderItems(soId),
    queryFn: async () => {
      const { data, error } = await withTimeout(
        supabase.from('sales_order_items').select(salesOrderItemColumns).eq('so_id', soId),
        DEFAULT_TIMEOUT_MS,
        'Fetch sales order items',
      );
      if (error) throw new Error(error.message);
      return toArray(data, salesOrderItemSchema) as SalesOrderItem[];
    },
    enabled: !!soId,
  });
};

export const useSalesOrdersItems = (soIds: string[]) => {
  return useQuery({
    queryKey: salesQueryKeys.orderItemsBulk(soIds),
    queryFn: async () => {
      if (soIds.length === 0) return new Map<string, SalesOrderItem[]>();
      const grouped = new Map<string, SalesOrderItem[]>();
      for (const item of await fetchSalesOrderItems(soIds) as SalesOrderItem[]) {
        const list = grouped.get(item.so_id) ?? [];
        list.push(item);
        grouped.set(item.so_id, list);
      }
      return grouped;
    },
    enabled: soIds.length > 0,
  });
};
