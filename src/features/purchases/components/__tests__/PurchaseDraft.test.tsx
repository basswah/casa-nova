import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PurchaseOrderForm } from '../PurchaseOrderForm';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/features/purchases/hooks/useSuppliers', () => ({ useSuppliers: () => ({ data: [{ id: 's1', name: 'Supplier' }] }) }));
vi.mock('@/features/inventory/hooks/useProducts', () => ({ useProducts: () => ({ data: [] }) }));
vi.mock('@/features/settings/hooks/useSettingsQuery', () => ({ useSettings: () => ({ data: { exchangeRate: 100 } }) }));
vi.mock('../purchase-orders/NewProductModal', () => ({ NewProductModal: () => null }));

describe('purchase invoice draft', () => {
  it('removes the selected first, middle and last rows', () => {
    render(<PurchaseOrderForm open onClose={vi.fn()} onSubmit={vi.fn()} />);
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: 'purchases.addItem' }));
    screen.getAllByLabelText('purchases.productName').forEach((input, index) =>
      fireEvent.change(input, { target: { value: `Row ${index + 1}` } }));
    fireEvent.click(screen.getAllByRole('button', { name: 'common.remove' })[0]);
    expect(screen.getAllByLabelText('purchases.productName').map(input => (input as HTMLInputElement).value)).toEqual(['Row 2', 'Row 3', 'Row 4']);
    fireEvent.click(screen.getAllByRole('button', { name: 'common.remove' })[1]);
    fireEvent.click(screen.getAllByRole('button', { name: 'common.remove' })[1]);
    expect((screen.getByLabelText('purchases.productName') as HTMLInputElement).value).toBe('Row 2');
  });

  it('preserves a rejected draft and clears it after confirmed success', async () => {
    const submit = vi.fn().mockRejectedValueOnce(new Error('Rejected')).mockResolvedValueOnce(undefined);
    const close = vi.fn();
    const view = render(<PurchaseOrderForm open onClose={close} onSubmit={submit} />);
    fireEvent.change(screen.getByLabelText('purchases.supplier'), { target: { value: 's1' } });
    fireEvent.change(screen.getByLabelText('purchases.productName'), { target: { value: 'Coffee' } });
    fireEvent.change(screen.getByLabelText('common.quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('purchases.unitUsd'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'purchases.createInvoice' }));
    await screen.findByText('Rejected');
    expect(screen.getByLabelText('purchases.productName')).toHaveValue('Coffee');
    fireEvent.click(screen.getByRole('button', { name: 'purchases.createInvoice' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    view.rerender(<PurchaseOrderForm open={false} onClose={close} onSubmit={submit} />);
    view.rerender(<PurchaseOrderForm open onClose={close} onSubmit={submit} />);
    expect(screen.getByLabelText('purchases.productName')).toHaveValue('');
    expect(screen.getByLabelText('purchases.supplier')).toHaveValue('');
  });
});
