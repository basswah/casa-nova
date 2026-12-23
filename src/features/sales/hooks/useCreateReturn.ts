import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createCustomerReturn, OperationUncertainError } from '@/features/sales/services/api';
import { invalidateBusinessQueries } from '@/lib/invalidate-business-queries';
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
    onSuccess: () => { void invalidateBusinessQueries(queryClient, 'sales_return'); },
  });
};
