import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { withTimeout, HEAVY_TIMEOUT_MS } from '@/lib/supabase-utils';
import { OperationRejected } from '@/lib/use-retryable-operation';

const settlementResultSchema = z.discriminatedUnion('success', [
  z.object({
    success: z.literal(true), settlement_id: z.string().min(1), total_cost_usd: z.number().finite(),
    total_cost_syp: z.number().finite(), has_legacy_cost: z.boolean(),
  }),
  z.object({ success: z.literal(false), error: z.string().optional() }),
]);

export interface SettlementReview {
  supplierId: string;
  itemIds: string[];
  adjustmentIds: string[];
  expectedUsd: number;
  expectedSyp: number;
}

export const settleConsignment = async (operationId: string, review: SettlementReview) => {
  const { data, error } = await withTimeout(supabase.rpc('create_reviewed_consignment_settlement', {
    p_operation_id: operationId, p_supplier_id: review.supplierId, p_sales_item_ids: review.itemIds,
    p_adjustment_ids: review.adjustmentIds, p_expected_usd: review.expectedUsd, p_expected_syp: review.expectedSyp,
  }), HEAVY_TIMEOUT_MS, 'Create consignment settlement').catch(async (err: unknown) => {
    const status = await supabase.rpc('get_operation_status', {
      p_operation_id: operationId, p_operation_type: 'consignment_settlement',
    });
    const parsed = z.object({ found: z.boolean(), result: z.unknown().optional() }).safeParse(status.data);
    if (!status.error && parsed.success && parsed.data.found) return { data: parsed.data.result, error: null };
    throw err;
  });
  if (error) throw new Error(error.message);
  const result = settlementResultSchema.safeParse(data);
  if (!result.success) throw new Error('Invalid response from consignment settlement');
  if (!result.data.success) throw new OperationRejected(result.data.error || 'Settlement failed');
  return result.data;
};
