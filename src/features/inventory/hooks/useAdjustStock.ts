import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { withTimeout, HEAVY_TIMEOUT_MS } from '@/lib/supabase-utils';
import { OperationRejected, useRetryableOperation } from '@/lib/use-retryable-operation';

export const useAdjustStock = () => {
  const queryClient = useQueryClient();
  const retryable = useRetryableOperation();
  return useMutation({
    mutationFn: (input: { productId: string; delta: number; reason: string }) => retryable(input, async id => {
      const { data, error } = await withTimeout(supabase.rpc('adjust_stock', {
        p_operation_id: id, p_product_id: input.productId, p_delta: input.delta, p_reason: input.reason,
      }), HEAVY_TIMEOUT_MS, 'Adjust stock');
      if (error) throw new Error(error.message);
      const result = z.object({ success: z.boolean(), error: z.string().optional() }).parse(data);
      if (!result.success) throw new OperationRejected(result.error || 'Stock adjustment failed');
    }),
    onSuccess: () => {
      for (const key of ['products', 'pos-products', 'dashboard']) queryClient.invalidateQueries({ queryKey: [key] });
    },
  });
};
