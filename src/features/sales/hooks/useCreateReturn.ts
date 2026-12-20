import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createCustomerReturn, OperationUncertainError } from '@/features/sales/services/api';
import { salesQueryKeys } from '@/features/sales/hooks/useSalesOrders';
import { reportQueryKeys } from '@/features/reports/hooks/useReports';
import type { BatchReturnInput } from '@/types/sales';
import { OperationRejected, useRetryableOperation } from '@/lib/use-retryable-operation';

export const useCreateReturn = () => {
  const queryClient = useQueryClient();
  const retryable = useRetryableOperation('sales_return');

  return useMutation({
    mutationFn: (payload: Omit<BatchReturnInput, 'operation_id'>) => retryable(payload, async operationId => {
      const result = await createCustomerReturn(operationId, payload);
      if (result.uncertain) throw new OperationUncertainError(result.error || 'Return result is not confirmed');
      if (!result.success) throw new OperationRejected(result.error || 'Return failed');
      return result;
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['pos-products'] });
      queryClient.invalidateQueries({ queryKey: salesQueryKeys.orders });
      queryClient.invalidateQueries({ queryKey: ['returns'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: salesQueryKeys.orderItemsAll });
      queryClient.invalidateQueries({ queryKey: salesQueryKeys.orderItemsBulkAll });
      queryClient.invalidateQueries({ queryKey: reportQueryKeys.all });
    },
  });
};
