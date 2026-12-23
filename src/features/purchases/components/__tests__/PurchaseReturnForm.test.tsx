import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PurchaseReturnForm } from '../PurchaseReturnForm';

const mocks = vi.hoisted(() => ({ submit: vi.fn(), lines: vi.fn() }));
vi.mock('../../hooks/usePurchaseOrders', () => ({ usePurchaseOrders: () => ({ data: [
  { id: 'received', order_date: '2026-12-01', status: 'received', supplier: { name: 'Supplier' } },
  { id: 'pending', order_date: '2026-12-02', status: 'pending' },
] }) }));
vi.mock('../../hooks/usePurchaseOrderItems', () => ({ usePurchaseOrderItems: (id: string | null) => {
  mocks.lines(id);
  return { data: id ? [{ id: 'line', product_id: 'product', quantity: 3, unit_price_usd: 2, unit_price_syp: 20000 }] : [] };
} }));
vi.mock('@/features/inventory/hooks/useProducts', () => ({ useProducts: () => ({ data: [{ id: 'product', name: 'Part' }] }) }));
vi.mock('../../hooks/usePurchaseReturns', () => ({ useCreatePurchaseReturn: () => ({ mutateAsync: mocks.submit }) }));
vi.mock('@/features/auth/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'actor' } }) }));
vi.mock('@/features/shared/store/toastSlice', () => ({ useToastStore: () => vi.fn() }));

describe('linked purchase returns', () => {
  it('requires a received invoice and sends its original line prices', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    mocks.submit.mockResolvedValue({});
    render(<PurchaseReturnForm open onClose={close} />);
    const selects = screen.getAllByRole('combobox');
    expect(screen.queryByText(/2026-12-02/)).not.toBeInTheDocument();
    expect(selects[1]).toBeDisabled();
    await user.selectOptions(selects[0], 'received');
    await user.selectOptions(selects[1], 'line');
    const quantity = screen.getByRole('spinbutton');
    await user.clear(quantity); await user.type(quantity, '2');
    await user.click(screen.getByRole('button', { name: /submit return/i }));
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledWith({
      po_id: 'received', purchase_order_item_id: 'line', product_id: 'product', quantity: 2,
      unit_price_usd: 2, unit_price_syp: 20000, reason: null, created_by: 'actor',
    }));
    expect(close).toHaveBeenCalled();
  });
});
