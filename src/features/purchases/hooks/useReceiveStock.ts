import { useMutation, useQueryClient } from '@tanstack/react-query';
import { receiveStock } from '../services/stock';

export const useReceiveStock = () => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async ({
      productId,
      quantity,
      unitCostUsd,
      unitCostSyp,
    }: {
      productId: string;
      quantity: number;
      unitCostUsd: number;
      unitCostSyp: number;
    }) => {
      // Atomic: the receive_stock RPC locks the row and recomputes the
      // weighted-average cost in a single transaction (no lost updates).
      await receiveStock({
        p_product_id: productId,
        p_quantity: quantity,
        p_unit_cost_usd: unitCostUsd,
        p_unit_cost_syp: unitCostSyp,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['pos-products'] });
      qc.invalidateQueries({ queryKey: ['purchase-orders'] });
    },
  });
};
