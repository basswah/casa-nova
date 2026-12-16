import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createCustomerReturn, OperationUncertainError } from '@/features/sales/services/api';
import { salesQueryKeys } from '@/features/sales/hooks/useSalesOrders';
import { reportQueryKeys } from '@/features/reports/hooks/useReports';
import type { BatchReturnInput } from '@/types/sales';

export const useCreateReturn = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: BatchReturnInput) => {
      const { operation_id: operationId, ...returnPayload } = payload;
      const result = await createCustomerReturn(operationId, returnPayload);
      if (!result.success && !result.uncertain) {
        throw new Error(result?.error || 'Return failed');
      }
      if (result.uncertain) throw new OperationUncertainError(result.error || 'Return result is not confirmed');
    },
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
