import { useMutation, useQueryClient } from '@tanstack/react-query';
import { receivePurchaseInvoice } from '../services/stock';
import { useRetryableOperation } from '@/lib/use-retryable-operation';

interface InvoiceItem {
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price_usd: number;
  unit_price_syp: number;
}

export const useCreatePurchaseInvoice = () => {
  const qc = useQueryClient();
  const retryable = useRetryableOperation('purchase_invoice');

  return useMutation({
    mutationFn: async ({
      order,
      items,
      userId,
    }: {
      order: {
        supplier_id: string;
        order_date: string;
        total_usd: number;
        total_syp: number;
        status: string;
      };
      items: InvoiceItem[];
      userId: string | null;
    }) => {
      const orderId = await retryable({ order, items, userId }, id => receivePurchaseInvoice(id, {
        order: { supplier_id: order.supplier_id, order_date: order.order_date, created_by: userId },
        items,
      }));
      return { ...order, id: orderId, status: 'received' };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['purchase-orders'] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['pos-products'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
};
