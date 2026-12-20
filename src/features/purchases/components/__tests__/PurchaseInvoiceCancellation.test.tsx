import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PurchaseOrder } from '@/types/purchases';
import { PurchaseInvoiceDetail } from '../PurchaseInvoiceDetail';
import { PurchaseInvoiceList } from '../PurchaseInvoiceList';

const mocks = vi.hoisted(() => ({
  order: undefined as PurchaseOrder | undefined,
  mutate: vi.fn(),
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/features/purchases/hooks/usePurchaseOrders', () => ({
  usePurchaseOrder: () => ({ data: mocks.order, isLoading: false, error: null }),
  usePurchaseOrders: () => ({ data: mocks.order ? [mocks.order] : [], isLoading: false, error: null }),
}));
vi.mock('@/features/purchases/hooks/usePurchaseOrderItems', () => ({
  usePurchaseOrderItems: () => ({ data: [], error: null }),
}));
vi.mock('@/features/purchases/hooks/useUpdatePurchaseOrderStatus', () => ({
  useUpdatePurchaseOrderStatus: () => ({ mutateAsync: mocks.mutate }),
}));
vi.mock('@/features/shared/store/toastSlice', () => ({ useToastStore: () => vi.fn() }));
vi.mock('@/features/purchases/components/purchase-orders/PODetailInfo', () => ({ PODetailInfo: () => null }));
vi.mock('@/features/purchases/components/purchase-orders/POItemsTable', () => ({ POItemsTable: () => null }));

const order = (status: PurchaseOrder['status']): PurchaseOrder => ({
  id: 'order-1', supplier_id: null, order_date: '2026-12-18',
  total_usd: 10, total_syp: 1000, status, created_at: '2026-12-18T12:00:00Z',
});

describe('purchase invoice cancellation', () => {
  beforeEach(() => { mocks.mutate.mockReset().mockResolvedValue(undefined); });

  it('does not offer cancellation for received invoices in the list or details', () => {
    mocks.order = order('received');
    render(<><PurchaseInvoiceList onView={vi.fn()} onAddInvoice={vi.fn()} />
      <PurchaseInvoiceDetail orderId="order-1" onClose={vi.fn()} /></>);
    expect(screen.queryByRole('button', { name: 'common.cancel' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'purchases.cancelInvoice' })).not.toBeInTheDocument();
  });

  it('offers cancellation for pending invoices', () => {
    mocks.order = order('pending');
    render(<><PurchaseInvoiceList onView={vi.fn()} onAddInvoice={vi.fn()} />
      <PurchaseInvoiceDetail orderId="order-1" onClose={vi.fn()} /></>);
    expect(screen.getByRole('button', { name: 'common.cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'purchases.cancelInvoice' })).toBeInTheDocument();
  });

  it('cancels a pending invoice without opening its details', async () => {
    mocks.order = order('pending');
    const onView = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      render(<PurchaseInvoiceList onView={onView} onAddInvoice={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
      await waitFor(() => expect(mocks.mutate).toHaveBeenCalledWith({ id: 'order-1', status: 'cancelled' }));
      expect(onView).not.toHaveBeenCalled();
    } finally {
      confirm.mockRestore();
    }
  });
});
