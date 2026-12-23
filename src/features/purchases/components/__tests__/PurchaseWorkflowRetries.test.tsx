import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import * as storeDay from '@/lib/store-day';
import { PurchaseOrderForm } from '../PurchaseOrderForm';
import { PurchaseReturnForm } from '../PurchaseReturnForm';
import { useCreatePurchaseInvoice } from '../../hooks/useCreatePurchaseInvoice';
import { useDeletePurchaseReturn } from '../../hooks/usePurchaseReturns';
import { useAdjustStock } from '@/features/inventory/hooks/useAdjustStock';
import { StockAdjustmentForm } from '@/features/inventory/components/StockAdjustmentForm';
import type { ReactNode } from 'react';
import type { Product } from '@/types/inventory';
import type { PurchaseReturn } from '@/types/purchases';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));
vi.mock('@/lib/operation-actor', () => ({ getOperationActor: () => 'manager-1' }));
vi.mock('../../hooks/usePurchaseOrders', () => ({ usePurchaseOrders: () => ({ data: [
  { id: 'order-1', order_date: '2026-12-18', status: 'received' },
] }) }));
vi.mock('../../hooks/usePurchaseOrderItems', () => ({ usePurchaseOrderItems: (id: string | null) => ({ data: id ? [
  { id: 'line-1', product_id: 'product-1', quantity: 3, unit_price_usd: 5, unit_price_syp: 500 },
] : [] }) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/features/purchases/hooks/useSuppliers', () => ({
  useSuppliers: () => ({ data: [{ id: 'supplier-1', name: 'Supplier' }] }),
}));
vi.mock('@/features/inventory/hooks/useProducts', () => ({
  useProducts: () => ({ data: [{ id: 'product-1', name: 'Product', quantity: 10, cost_usd: 5 }] }),
}));
vi.mock('@/features/settings/hooks/useSettingsQuery', () => ({
  useSettings: () => ({ data: { exchangeRate: 100 } }),
}));
vi.mock('../purchase-orders/NewProductModal', () => ({ NewProductModal: () => null }));
vi.mock('@/features/auth/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'manager-1' } }) }));
vi.mock('@/features/shared/store/toastSlice', () => ({ useToastStore: () => vi.fn() }));

const product: Product = {
  id: 'product-1', name: 'Product', sku: null, category_id: null, supplier_id: null,
  price_usd: 5, price_syp: 500, cost_usd: 5, cost_syp: 500, quantity: 10,
  is_consignment: false, created_at: '2026-12-18', updated_at: '2026-12-18',
};
const purchaseReturn: PurchaseReturn = {
  id: 'return-1', product_id: 'product-1', po_id: null, quantity: 1,
  unit_price_usd: 5, unit_price_syp: 500, reason: null, created_by: 'manager-1', created_at: '2026-12-18',
};

const TestProviders = ({ children }: { children: ReactNode }) => {
  const [client] = useState(() => new QueryClient({ defaultOptions: { mutations: { retry: false } } }));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

describe('purchase workflows after a lost response', () => {
  beforeEach(() => { rpc.mockReset(); });

  it('retries the invoice form with the same operation ID after the server commits', async () => {
    const date = vi.spyOn(storeDay, 'formatStoreDate').mockReturnValue('2026-12-20');
    const committed = new Map<string, string>();
    rpc.mockImplementation(async (_name: string, args: { p_operation_id: string }) => {
      if (!committed.has(args.p_operation_id)) {
        committed.set(args.p_operation_id, 'order-1');
        return { data: null, error: { message: 'connection lost' } };
      }
      return { data: { success: true, order_id: committed.get(args.p_operation_id) }, error: null };
    });
    const closed = vi.fn();
    function Form() {
      const create = useCreatePurchaseInvoice();
      const [open, setOpen] = useState(true);
      return <>
        <button onClick={() => setOpen(true)}>Reopen</button>
        <PurchaseOrderForm open={open} onClose={() => { closed(); setOpen(false); }} onSubmit={async (order, items) => {
          await create.mutateAsync({ order, items, userId: 'manager-1' });
        }} />
      </>;
    }
    render(<Form />, { wrapper: TestProviders });
    fireEvent.change(screen.getByLabelText('purchases.supplier'), { target: { value: 'supplier-1' } });
    fireEvent.change(screen.getByLabelText('purchases.product'), { target: { value: 'product-1' } });
    fireEvent.change(screen.getByLabelText('common.quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('purchases.unitUsd'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'purchases.createInvoice' }));
    await screen.findByText('connection lost');
    await waitFor(() => {
      expect(screen.getByLabelText('common.quantity')).toBeDisabled();
      expect(screen.getByRole('button', { name: 'common.close' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'purchases.createInvoice' })).toBeEnabled();
    });
    date.mockReturnValue('2026-12-21');
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    await waitFor(() => {
      expect(screen.getByLabelText('common.quantity')).toBeDisabled();
      expect(screen.getByRole('button', { name: 'purchases.createInvoice' })).toBeEnabled();
    });
    fireEvent.click(screen.getByRole('button', { name: 'purchases.createInvoice' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(closed).toHaveBeenCalledTimes(2));
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1]);
    expect(committed.size).toBe(1);
    date.mockRestore();
  });

  it('retries the return form without recording a second return', async () => {
    const committed = new Set<string>();
    rpc.mockImplementation(async (_name: string, args: { p_operation_id: string }) => {
      if (!committed.has(args.p_operation_id)) {
        committed.add(args.p_operation_id);
        return { data: null, error: { message: 'connection lost' } };
      }
      return { data: { success: true, purchase_return: purchaseReturn }, error: null };
    });
    const closed = vi.fn();
    render(<PurchaseReturnForm open onClose={closed} />, { wrapper: TestProviders });
    const selects = screen.getAllByRole('combobox');
    fireEvent.change(selects[0], { target: { value: 'order-1' } });
    fireEvent.change(selects[1], { target: { value: 'line-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'returns.submitReturn' }));
    await screen.findByText('connection lost');
    fireEvent.click(screen.getByRole('button', { name: 'returns.submitReturn' }));
    await waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
    expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1]);
    expect(committed.size).toBe(1);
  });

  it('retries the stock adjustment form with the original operation ID', async () => {
    const committed = new Set<string>();
    rpc.mockImplementation(async (_name: string, args: { p_operation_id: string }) => {
      if (!committed.has(args.p_operation_id)) {
        committed.add(args.p_operation_id);
        return { data: null, error: { message: 'connection lost' } };
      }
      return { data: { success: true, quantity: 11 }, error: null };
    });
    const closed = vi.fn();
    function Form() {
      const adjust = useAdjustStock();
      return <StockAdjustmentForm product={product} onClose={closed} loading={adjust.isPending}
        onSubmit={async input => { await adjust.mutateAsync(input); }} />;
    }
    render(<Form />, { wrapper: TestProviders });
    fireEvent.change(screen.getByLabelText('inventory.adjustQuantity'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('inventory.adjustReason'), { target: { value: 'count' } });
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
    expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1]);
    expect(committed.size).toBe(1);
  });

  it('retries voiding a return with the original operation ID', async () => {
    const committed = new Set<string>();
    rpc.mockImplementation(async (_name: string, args: { p_operation_id: string }) => {
      if (!committed.has(args.p_operation_id)) {
        committed.add(args.p_operation_id);
        return { data: null, error: { message: 'connection lost' } };
      }
      return { data: { success: true, return_id: purchaseReturn.id }, error: null };
    });
    const { result } = renderHook(() => useDeletePurchaseReturn(), { wrapper: TestProviders });
    await act(async () => {
      await expect(result.current.mutateAsync(purchaseReturn)).rejects.toThrow('connection lost');
      await expect(result.current.mutateAsync(purchaseReturn)).resolves.toBeUndefined();
    });
    expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1]);
    expect(committed.size).toBe(1);
  });
});

// A success without the quantity is an uncertain response and must remain retryable.
describe('stock adjustment response', () => {
  it('rejects malformed success and retries the same operation ID', async () => {
    rpc.mockReset()
      .mockResolvedValueOnce({ data: { success: true }, error: null })
      .mockResolvedValueOnce({ data: { success: true, quantity: 11 }, error: null });
    const { result } = renderHook(() => useAdjustStock(), { wrapper: TestProviders });
    const input = { productId: 'product-1', delta: 1, reason: 'count' };
    await act(async () => {
      await expect(result.current.mutateAsync(input)).rejects.toThrow();
      await expect(result.current.mutateAsync(input)).resolves.toBeUndefined();
    });
    expect(rpc.mock.calls[0][1].p_operation_id).toBe(rpc.mock.calls[1][1].p_operation_id);
  });
});
vi.mock('@/lib/operation-actor', () => ({ getOperationActor: () => 'test-user' }));
