import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRetryableOperation } from '@/lib/use-retryable-operation';
import { adjustStock } from '../services/stock';

export const useAdjustStock = () => {
  const queryClient = useQueryClient();
  const retryable = useRetryableOperation('stock_adjustment');
  return useMutation({
    mutationFn: (input: { productId: string; delta: number; reason: string }) =>
      retryable(input, id => adjustStock(id, input)),
    onSuccess: () => {
      for (const key of ['products', 'pos-products', 'dashboard']) queryClient.invalidateQueries({ queryKey: [key] });
    },
  });
};
