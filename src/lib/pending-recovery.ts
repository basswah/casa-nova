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
const salePayload = z.object({ items: z.array(saleLine).min(1), paymentMethod: z.literal('cash'),
  pricing: z.object({ baseItems: z.array(saleLine).min(1), discount: z.number().finite().min(0).lt(100) }).optional() });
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
  purchase_order_item_id: id.nullable().optional(),
  product_id: id.nullable(), po_id: id.nullable(), quantity,
  unit_price_usd: amount, unit_price_syp: amount, reason: z.string().nullable(), created_by: id.nullable(),
});
const stockPayload = z.object({ productId: id, delta: z.number().int().refine(n => n !== 0), reason: id });
const supplierPayload = z.object({ name: id, contact_info: z.string().nullable() });
const accountPayload = z.object({ email: z.string().email(), displayName: id, role: z.enum(['admin','manager','cashier']) });
const settingsPayload = z.object({ values: z.record(z.string(), z.string()), expected: z.record(z.string(), z.string()) });
const settlementPayload = z.object({
  supplierId: id, itemIds: z.array(id), adjustmentIds: z.array(id),
  expectedUsd: z.number().finite(), expectedSyp: z.number().finite(),
});
const failure = z.object({ success: z.literal(false), error: z.string().optional() });
const successSchemas = {
  account_create: z.object({ id, email: z.string().email() }),
  settings_write: z.object({ success: z.literal(true), count: z.number().int().nonnegative() }),
  supplier_create: z.object({ success: z.literal(true) }),
  sale: z.object({ success: z.literal(true), order_id: id }),
  sales_return: z.object({ success: z.literal(true) }),
  purchase_invoice: z.object({ success: z.literal(true), order_id: id }),
  purchase_return: z.object({ success: z.literal(true), purchase_return: z.object({ id }) }),
  purchase_return_void: z.object({ success: z.literal(true), return_id: id }),
  purchase_order_cancel: z.object({ success: z.literal(true), order_id: id }),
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
  if (record.type === 'account_create') {
    accountPayload.parse(record.payload);
    const { adminApi } = await import('./admin-api');
    const result = await adminApi.recoverCreateUser(record.id);
    assertActor(record);
    if (result.status === 'pending') return 'unknown';
    await finishPendingOperation(record, result.status === 'complete' ? 'success' : 'rejected');
    return result.status === 'complete' ? 'confirmed' : 'rejected';
  }
  if (record.type === 'supplier_create') {
    const payload = supplierPayload.parse(record.payload);
    const { data, error } = await withTimeout(supabase.from('suppliers').select('id,name,contact_info').eq('id', record.id).maybeSingle());
    assertActor(record);
    if (error) throw new Error(error.message);
    if (!data) return 'unknown';
    if (data.name !== payload.name || (data.contact_info ?? null) !== payload.contact_info) {
      throw new Error('Supplier creation requires reconciliation.');
    }
    await finishPendingOperation(record, 'success');
    return 'confirmed';
  }
  const { data, error } = await withTimeout(supabase.rpc('get_operation_status', {
    p_operation_id: record.id, p_operation_type: record.type,
  }), DEFAULT_TIMEOUT_MS, 'Check operation status');
  assertActor(record);
  if (error) throw new Error(error.message);
  const status = z.object({ found: z.boolean(), result: z.unknown().optional() }).parse(data);
  if (!status.found) return 'unknown';
  if (failure.safeParse(status.result).success) {
    await finishPendingOperation(record, 'rejected');
    return 'rejected';
  }
  successSchemas[record.type].parse(status.result);
  await finishPendingOperation(record, 'success');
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
      case 'account_create':
        throw new Error('Account creation is awaiting reconciliation. Reopen the form with the original details to retry.');
      case 'settings_write': {
        const payload = settingsPayload.parse(record.payload);
        const { saveSettings } = await import('@/features/settings/services/api');
        assertActor(record);
        await saveSettings(operationId, payload);
        break;
      }
      case 'supplier_create': {
        const payload = supplierPayload.parse(record.payload);
        const { createSupplierWithId } = await import('@/features/purchases/hooks/useSuppliers');
        assertActor(record);
        await createSupplierWithId({ id: operationId, ...payload });
        break;
      }
      case 'sale': {
        const payload = salePayload.parse(record.payload);
        const { completeSale, OperationUncertainError } = await import('@/features/sales/services/api');
        assertActor(record);
        const result = payload.pricing
          ? await completeSale(operationId, payload.items, payload.paymentMethod, payload.pricing)
          : await completeSale(operationId, payload.items, payload.paymentMethod);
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
        if (!payload.purchase_order_item_id) throw new Error('This older purchase return requires manual reconciliation.');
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
      case 'purchase_order_cancel': {
        const payload = z.object({ id }).parse(record.payload);
        const { cancelPendingPurchaseOrder } = await import('@/features/purchases/services/cancel-purchase-order');
        assertActor(record);
        await cancelPendingPurchaseOrder(operationId, payload.id);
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
        const parsed = settlementPayload.safeParse(record.payload);
        if (!parsed.success) throw new Error('This older settlement needs manual reconciliation before retrying.');
        const payload = parsed.data;
        const { settleConsignment } = await import('@/features/consignment/services/settlement');
        assertActor(record);
        await settleConsignment(operationId, payload);
        break;
      }
    }
  }, record.id);
  return 'confirmed' as const;
};
