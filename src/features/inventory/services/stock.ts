import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { HEAVY_TIMEOUT_MS, withTimeout } from '@/lib/supabase-utils';
import { OperationRejected } from '@/lib/use-retryable-operation';

const adjustmentResult = z.discriminatedUnion('success', [
  z.object({ success: z.literal(true), quantity: z.number().int().nonnegative() }),
  z.object({ success: z.literal(false), error: z.string().optional() }),
]);

export const adjustStock = async (
  operationId: string,
  input: { productId: string; delta: number; reason: string },
): Promise<void> => {
  const { data, error } = await withTimeout(supabase.rpc('adjust_stock', {
    p_operation_id: operationId,
    p_product_id: input.productId,
    p_delta: input.delta,
    p_reason: input.reason,
  }), HEAVY_TIMEOUT_MS, 'Adjust stock');
  if (error) throw new Error(error.message);
  const result = adjustmentResult.safeParse(data);
  if (!result.success) throw new Error('Invalid response from stock adjustment service');
  if (!result.data.success) throw new OperationRejected(result.data.error || 'Stock adjustment failed');
};
