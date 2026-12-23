import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRetryableOperation } from '@/lib/use-retryable-operation';
import { cancelPendingPurchaseOrder } from '../services/cancel-purchase-order';
import { invalidateBusinessQueries } from '@/lib/invalidate-business-queries';

export const useUpdatePurchaseOrderStatus = () => {
  const qc = useQueryClient();
  const retryable = useRetryableOperation('purchase_order_cancel');
  return useMutation({
    mutationFn: ({ id }: { id: string; status: 'cancelled' }) =>
      retryable({ id }, operationId => cancelPendingPurchaseOrder(operationId, id)),
    onSuccess: () => { void invalidateBusinessQueries(qc, 'purchase_order_cancel'); },
  });
};
