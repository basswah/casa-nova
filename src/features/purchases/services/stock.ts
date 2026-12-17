import { supabase } from '@/lib/supabase';
import { withTimeout, HEAVY_TIMEOUT_MS } from '@/lib/supabase-utils';
import type { Json, Database } from '@/types/database';
import type { NewPurchaseReturn, PurchaseReturn } from '@/types/purchases';
import { purchaseReturnSchema } from '@/types/schemas';
import { z } from 'zod';
import { OperationRejected } from '@/lib/use-retryable-operation';

type ReceiveStockInput = Database['public']['Functions']['receive_stock']['Args'];

const operationResultSchema = z.object({
  success: z.boolean(),
  error: z.string().optional(),
});


const assertOperationSucceeded = (data: unknown, label: string): void => {
  const result = operationResultSchema.safeParse(data);
  if (!result.success) throw new Error(`Invalid response from ${label}`);
  if (!result.data.success) throw new Error(result.data.error || `${label} failed`);
};

export const receiveStock = async (input: ReceiveStockInput): Promise<void> => {
  const { data, error } = await withTimeout(
    supabase.rpc('receive_stock', input),
    HEAVY_TIMEOUT_MS,
    'Update stock',
  );
  if (error) throw new Error(error.message);
  assertOperationSucceeded(data, 'Stock service');
};

export const receivePurchaseInvoice = async (operationId: string, input: {
  order: { supplier_id: string | null; order_date: string; created_by: string | null };
  items: Array<{
    product_id: string | null;
    product_name: string;
    quantity: number;
    unit_price_usd: number;
    unit_price_syp: number;
  }>;
}): Promise<string> => {
  const order: Json = {
    supplier_id: input.order.supplier_id,
    order_date: input.order.order_date,
    created_by: input.order.created_by,
  };
  const items: Json = input.items.map(item => ({
    product_id: item.product_id,
    product_name: item.product_name,
    create_new: item.product_id === null,
    quantity: item.quantity,
    unit_price_usd: item.unit_price_usd,
    unit_price_syp: item.unit_price_syp,
  }));
  const { data, error } = await withTimeout(
    supabase.rpc('create_purchase_invoice_v2', { p_operation_id: operationId, p_order: order, p_items: items }),
    HEAVY_TIMEOUT_MS,
    'Create purchase invoice',
  );
  if (error) throw new Error(error.message);
  const result = z.object({ success: z.boolean(), order_id: z.string().optional(), error: z.string().optional() }).safeParse(data);
  if (!result.success) throw new Error('Invalid response from purchase invoice service');
  if (!result.data.success || !result.data.order_id) {
    if (!result.data.success) throw new OperationRejected(result.data.error || 'Failed to create purchase invoice');
    throw new Error('Invalid response from purchase invoice service');
  }
  return result.data.order_id;
};

export const createPurchaseReturn = async (operationId: string, payload: NewPurchaseReturn): Promise<PurchaseReturn> => {
  const json: Json = {
    product_id: payload.product_id,
    po_id: payload.po_id,
    quantity: payload.quantity,
    unit_price_usd: payload.unit_price_usd,
    unit_price_syp: payload.unit_price_syp,
    reason: payload.reason,
  };
  const { data, error } = await withTimeout(
    supabase.rpc('create_purchase_return_v2', { p_operation_id: operationId, p_return: json }),
    HEAVY_TIMEOUT_MS,
    'Create purchase return',
  );
  if (error) throw new Error(error.message);
  const result = z.object({
    success: z.boolean(),
    purchase_return: z.unknown(),
    error: z.string().optional(),
  }).safeParse(data);
  if (!result.success) throw new Error('Invalid response from purchase return service');
  if (!result.data.success) throw new OperationRejected(result.data.error || 'Failed to create purchase return');
  return purchaseReturnSchema.parse(result.data.purchase_return);
};

export const deletePurchaseReturn = async (operationId: string, id: string): Promise<void> => {
  const { data, error } = await withTimeout(
    supabase.rpc('void_purchase_return', { p_operation_id: operationId, p_return_id: id }),
    HEAVY_TIMEOUT_MS,
    'Delete purchase return',
  );
  if (error) throw new Error(error.message);
  const result = operationResultSchema.safeParse(data);
  if (!result.success) throw new Error('Invalid response from purchase return service');
  if (!result.data.success) throw new OperationRejected(result.data.error || 'Purchase return failed');
};
