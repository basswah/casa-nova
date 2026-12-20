import { z } from 'zod';
import { supabase } from './supabase';
import { withTimeout, DEFAULT_TIMEOUT_MS } from './supabase-utils';
import { getOperationActor } from './operation-actor';
import {
  finishPendingOperation, runPendingOperation, isOperationInFlight, OperationRejected,
  type PendingOperation, type OperationType,
} from './pending-operations';

const id = z.string().min(1);
const amount = z.number().finite().nonnegative();
const quantity = z.number().int().positive();
const saleLine = z.object({
  product_id: id, quantity, unit_price_usd: amount, unit_price_syp: amount,
});
const salePayload = z.object({ items: z.array(saleLine).min(1), paymentMethod: z.literal('cash') });
const returnPayload = z.object({
  so_id: id, reason: z.string(),
  items: z.array(saleLine.extend({ item_id: id })).min(1),
});
const invoicePayload = z.object({
  order: z.object({ supplier_id: id, order_date: id, total_usd: amount, total_syp: amount, status: z.string() }),
  items: z.array(z.object({
    product_id: id.nullable(), product_name: z.string(), quantity,
    unit_price_usd: amount, unit_price_syp: amount,
  })).min(1),
  userId: id.nullable(),
});
const purchaseReturnPayload = z.object({
  product_id: id.nullable(), po_id: id.nullable(), quantity,
  unit_price_usd: amount, unit_price_syp: amount, reason: z.string().nullable(), created_by: id.nullable(),
});
const stockPayload = z.object({ productId: id, delta: z.number().int().refine(n => n !== 0), reason: id });
const settlementPayload = z.object({ supplierId: id, itemIds: z.array(id) });
const failure = z.object({ success: z.literal(false), error: z.string().optional() });
const successSchemas = {
  sale: z.object({ success: z.literal(true), order_id: id }),
  sales_return: z.object({ success: z.literal(true) }),
  purchase_invoice: z.object({ success: z.literal(true), order_id: id }),
  purchase_return: z.object({ success: z.literal(true), purchase_return: z.object({ id }) }),
  purchase_return_void: z.object({ success: z.literal(true), return_id: id }),
  stock_adjustment: z.object({ success: z.literal(true), quantity: z.number().int().nonnegative() }),
  consignment_settlement: z.object({
    success: z.literal(true), settlement_id: id, total_cost_usd: z.number().finite(),
    total_cost_syp: z.number().finite(), has_legacy_cost: z.boolean(),
  }),
} satisfies Record<OperationType, z.ZodTypeAny>;

const assertActor = (record: PendingOperation) => {
  if (getOperationActor() !== record.actorId) throw new Error('The signed-in account changed.');
};

export const checkPendingOperation = async (record: PendingOperation): Promise<'confirmed' | 'rejected' | 'unknown'> => {
  assertActor(record);
  if (isOperationInFlight(record.actorId, record.type)) return 'unknown';
  const { data, error } = await withTimeout(supabase.rpc('get_operation_status', {
    p_operation_id: record.id, p_operation_type: record.type,
  }), DEFAULT_TIMEOUT_MS, 'Check operation status');
  assertActor(record);
  if (error) throw new Error(error.message);
  const status = z.object({ found: z.boolean(), result: z.unknown().optional() }).parse(data);
  if (!status.found) return 'unknown';
  if (failure.safeParse(status.result).success) {
    finishPendingOperation(record, 'rejected');
    return 'rejected';
  }
  successSchemas[record.type].parse(status.result);
  finishPendingOperation(record, 'success');
  return 'confirmed';
};

export const retryPendingOperation = async (record: PendingOperation) => {
  assertActor(record);
  const status = await checkPendingOperation(record);
  if (status !== 'unknown') return status;
  assertActor(record);
  await runPendingOperation(record.actorId, record.type, record.payload, async operationId => {
    assertActor(record);
    switch (record.type) {
      case 'sale': {
        const payload = salePayload.parse(record.payload);
        const { completeSale, OperationUncertainError } = await import('@/features/sales/services/api');
        assertActor(record);
        const result = await completeSale(operationId, payload.items, payload.paymentMethod);
        if (result.uncertain) throw new OperationUncertainError(result.error);
        if (!result.success) throw new OperationRejected(result.error || 'Sale rejected');
        break;
      }
      case 'sales_return': {
        const payload = returnPayload.parse(record.payload);
        const { createCustomerReturn, OperationUncertainError } = await import('@/features/sales/services/api');
        assertActor(record);
        const result = await createCustomerReturn(operationId, payload);
        if (result.uncertain) throw new OperationUncertainError(result.error);
        if (!result.success) throw new OperationRejected(result.error || 'Return rejected');
        break;
      }
      case 'purchase_invoice': {
        const payload = invoicePayload.parse(record.payload);
        if (payload.userId && payload.userId !== record.actorId) throw new Error('Operation owner mismatch.');
        const { receivePurchaseInvoice } = await import('@/features/purchases/services/stock');
        assertActor(record);
        await receivePurchaseInvoice(operationId, {
          order: { supplier_id: payload.order.supplier_id, order_date: payload.order.order_date, created_by: payload.userId },
          items: payload.items,
        });
        break;
      }
      case 'purchase_return': {
        const payload = purchaseReturnPayload.parse(record.payload);
        if (payload.created_by && payload.created_by !== record.actorId) throw new Error('Operation owner mismatch.');
        const { createPurchaseReturn } = await import('@/features/purchases/services/stock');
        assertActor(record);
        await createPurchaseReturn(operationId, payload);
        break;
      }
      case 'purchase_return_void': {
        const returnId = id.parse(record.payload);
        const { deletePurchaseReturn } = await import('@/features/purchases/services/stock');
        assertActor(record);
        await deletePurchaseReturn(operationId, returnId);
        break;
      }
      case 'stock_adjustment': {
        const payload = stockPayload.parse(record.payload);
        const { adjustStock } = await import('@/features/inventory/services/stock');
        assertActor(record);
        await adjustStock(operationId, payload);
        break;
      }
      case 'consignment_settlement': {
        const payload = settlementPayload.parse(record.payload);
        const { settleConsignment } = await import('@/features/consignment/services/settlement');
        assertActor(record);
        await settleConsignment(operationId, payload.supplierId, payload.itemIds);
        break;
      }
    }
  }, record.id);
  return 'confirmed' as const;
};
