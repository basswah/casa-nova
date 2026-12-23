import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { withTimeout, HEAVY_TIMEOUT_MS } from '@/lib/supabase-utils';
import { OperationRejected } from '@/lib/pending-operations';

const responseSchema = z.discriminatedUnion('success', [
  z.object({ success: z.literal(true), order_id: z.string() }),
  z.object({ success: z.literal(false), error: z.string().optional() }),
]);

export const cancelPendingPurchaseOrder = async (operationId: string, orderId: string): Promise<string> => {
  const { data, error } = await withTimeout(supabase.rpc('cancel_pending_purchase_order', {
    p_operation_id: operationId, p_order_id: orderId,
  }), HEAVY_TIMEOUT_MS, 'Cancel purchase order');
  if (error) throw new Error(error.message);
  const result = responseSchema.parse(data);
  if (!result.success) throw new OperationRejected(result.error || 'Purchase cancellation rejected');
  if (result.order_id !== orderId) throw new Error('Invalid purchase cancellation response');
  return result.order_id;
};
