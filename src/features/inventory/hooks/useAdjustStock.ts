import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRetryableOperation } from '@/lib/use-retryable-operation';
import { adjustStock } from '../services/stock';
import { invalidateBusinessQueries } from '@/lib/invalidate-business-queries';

export const useAdjustStock = () => {
  const queryClient = useQueryClient();
  const retryable = useRetryableOperation('stock_adjustment');
  return useMutation({
    mutationFn: (input: { productId: string; delta: number; reason: string }) =>
      retryable(input, id => adjustStock(id, input)),
    onSuccess: () => { void invalidateBusinessQueries(queryClient, 'stock_adjustment'); },
  });
};
