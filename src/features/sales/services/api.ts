import { supabase } from '@/lib/supabase';
import { toArray, toSingle, withTimeout, DEFAULT_TIMEOUT_MS, HEAVY_TIMEOUT_MS } from '@/lib/supabase-utils';
import { fetchAllKeysetPages, type KeysetCursor } from '@/lib/keyset-pagination';
import { salesOrderItemSchema, salesOrderSchema } from '@/types/schemas';
import type { UpdateSalesOrder } from '@/types/sales';
import type { CheckoutPayload, RpcSaleResponse } from '@/types/pos';
import type { Json } from '@/types/database';
import type { BatchReturnInput } from '@/types/sales';
import { z } from 'zod';

const saleResponseSchema = z.object({
  success: z.boolean(),
  order_id: z.string().optional(),
  error: z.string().optional(),
});

const operationStatusSchema = z.object({
  found: z.boolean(),
  result: z.unknown().optional(),
});

const parseSaleResponse = (value: unknown, requireOrderId = false): RpcSaleResponse => {
  const parsed = saleResponseSchema.safeParse(value);
  if (!parsed.success || (requireOrderId && parsed.data.success && !parsed.data.order_id)) {
    return { success: false, error: 'Invalid response from sale service' };
  }
  return parsed.data;
};

export class OperationUncertainError extends Error {
  readonly uncertain = true;
}

export const getOperationStatus = async (operationId: string, type?: 'sale' | 'sales_return'): Promise<{ found: boolean; result?: RpcSaleResponse }> => {
  const { data, error } = await withTimeout(
    supabase.rpc('get_operation_status', { p_operation_id: operationId, ...(type ? { p_operation_type: type } : {}) }),
    DEFAULT_TIMEOUT_MS,
    'Check sale status',
  );
  if (error) throw new Error(error.message);
  const parsed = operationStatusSchema.safeParse(data);
  if (!parsed.success) throw new Error('Invalid response from operation status service');
  const result = parsed.data.result === undefined ? undefined : parseSaleResponse(parsed.data.result);
  if (result?.error === 'Invalid response from sale service') throw new Error(result.error);
  return {
    found: parsed.data.found,
    ...(result === undefined ? {} : { result }),
  };
};

const getOperationStatusOrUnknown = (operationId: string, type: 'sale' | 'sales_return') =>
  getOperationStatus(operationId, type).catch((): { found: boolean; result?: RpcSaleResponse } => ({ found: false }));

const confirmedSaleStatus = async (operationId: string) => {
  const status = await getOperationStatusOrUnknown(operationId, 'sale');
  return status.found && status.result && (!status.result.success || status.result.order_id)
    ? status.result : undefined;
};

export const fetchSalesOrders = async () => {
  return fetchAllKeysetPages(async (cursor: KeysetCursor | null, pageSize) => {
    const { data, error } = await withTimeout(
      supabase.rpc('get_sales_orders_page', {
        p_cursor_date: cursor?.date ?? null,
        p_cursor_id: cursor?.id ?? null,
        p_page_size: pageSize,
      }),
      DEFAULT_TIMEOUT_MS,
      'Fetch sales orders page',
    );
    if (error) throw new Error(error.message);
    const parsedPage = z.object({ items: z.array(z.unknown()) }).parse(data);
    return parsedPage.items.map(item => salesOrderSchema.parse(item));
  }, order => order.business_date, 200);
};

export const fetchSalesOrderItems = async (orderIds: string[]) => {
  if (!orderIds.length) return [];
  const allItems: z.infer<typeof salesOrderItemSchema>[] = [];
  for (let offset = 0; offset < orderIds.length; offset += 100) {
    const chunk = orderIds.slice(offset, offset + 100);
    const pageItems = await fetchAllKeysetPages<z.output<typeof salesOrderItemSchema>>(async (cursor, pageSize) => {
      let query = supabase.from('sales_order_items').select('*').in('so_id', chunk)
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(pageSize);
      if (cursor) query = query.or(`created_at.lt.${cursor.date},and(created_at.eq.${cursor.date},id.lt.${cursor.id})`);
      const { data, error } = await withTimeout(query, DEFAULT_TIMEOUT_MS, 'Fetch sales order item page');
      if (error) throw new Error(error.message);
      return toArray(data, salesOrderItemSchema).map(item => salesOrderItemSchema.parse(item));
    }, item => item.created_at, 500);
    allItems.push(...pageItems);
  }
  return allItems;
};

export const updateSalesOrder = async (id: string, payload: UpdateSalesOrder) => {
  const { data, error } = await withTimeout(
    supabase.from('sales_orders').update(payload).eq('id', id).select().single(),
    DEFAULT_TIMEOUT_MS,
    'Update sales order',
  );
  if (error) throw new Error(error.message);
  return toSingle(data, salesOrderSchema);
};

export const deleteSalesOrder = async (id: string): Promise<void> => {
  await withTimeout(
    supabase.from('sales_order_items').delete().eq('so_id', id),
    DEFAULT_TIMEOUT_MS,
    'Delete sales order items',
  );
  const { error } = await withTimeout(
    supabase.from('sales_orders').delete().eq('id', id),
    DEFAULT_TIMEOUT_MS,
    'Delete sales order',
  );
  if (error) throw new Error(error.message);
};

/**
 * Completes a sale atomically via the `complete_sale` Postgres RPC.
 * The database function locks stock rows, validates availability, inserts the
 * order + items, deducts stock, and rolls the whole thing back on any failure.
 */
export const completeSale = async (
  operationId: string,
  items: CheckoutPayload['items'],
  paymentMethod: string = 'cash',
): Promise<RpcSaleResponse> => {
  const saleItems: Json = items.map(item => ({
    product_id: item.product_id,
    quantity: item.quantity,
    unit_price_usd: item.unit_price_usd,
    unit_price_syp: item.unit_price_syp,
  }));
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('complete_sale_v2', {
        p_operation_id: operationId,
        p_items: saleItems,
        p_payment_method: paymentMethod,
      }),
      HEAVY_TIMEOUT_MS,
      'Complete sale',
    );

    if (error) {
      const status = await confirmedSaleStatus(operationId);
      if (status) return status;
      return { success: false, uncertain: true, error: error.message };
    }
    const result = parseSaleResponse(data, true);
    if (result.error === 'Invalid response from sale service') {
      const status = await confirmedSaleStatus(operationId);
      if (status) return status;
      return { success: false, uncertain: true, error: result.error };
    }
    return result;
  } catch (error) {
    const status = await confirmedSaleStatus(operationId);
    if (status) return status;
    return { success: false, uncertain: true, error: error instanceof Error ? error.message : 'Sale result is not confirmed' };
  }
};

export const createCustomerReturn = async (operationId: string, payload: Omit<BatchReturnInput, 'operation_id'>): Promise<RpcSaleResponse> => {
  const items: Json = payload.items.map(item => ({
    item_id: item.item_id,
    product_id: item.product_id,
    quantity: item.quantity,
  }));
  const { data, error } = await withTimeout(
    supabase.rpc('create_return_v2', {
      p_operation_id: operationId,
      p_so_id: payload.so_id,
      p_reason: payload.reason,
      p_items: items,
    }),
    HEAVY_TIMEOUT_MS,
    'Create customer return',
  ).catch(async (err: unknown) => {
    const status = await getOperationStatusOrUnknown(operationId, 'sales_return');
    if (status.found && status.result) return { data: status.result, error: null };
    throw new OperationUncertainError(err instanceof Error ? err.message : 'Return result is not confirmed');
  });
  if (error) {
    const status = await getOperationStatusOrUnknown(operationId, 'sales_return');
    if (status.found && status.result) return status.result;
    throw new OperationUncertainError(error.message);
  }
  const result = parseSaleResponse(data);
  if (!result.success && result.error === 'Invalid response from sale service') {
    const status = await getOperationStatusOrUnknown(operationId, 'sales_return');
    if (status.found && status.result) return status.result;
    throw new OperationUncertainError(result.error);
  }
  return result;
};
