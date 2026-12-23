import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PurchaseOrderForm } from '../PurchaseOrderForm';

const { rate } = vi.hoisted(() => ({ rate: { value: 1.4 } }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/features/purchases/hooks/useSuppliers', () => ({
  useSuppliers: () => ({ data: [{ id: 's1', name: 'Supplier' }] }),
}));
vi.mock('@/features/inventory/hooks/useProducts', () => ({
  useProducts: () => ({ data: [{ id: 'p1', name: 'Product', quantity: 10 }] }),
}));
vi.mock('@/features/settings/hooks/useSettingsQuery', () => ({
  useSettings: () => ({ data: { exchangeRate: rate.value } }),
}));
vi.mock('../purchase-orders/NewProductModal', () => ({ NewProductModal: () => null }));

const fillInvoice = () => {
  fireEvent.change(screen.getByLabelText('purchases.supplier'), { target: { value: 's1' } });
  fireEvent.change(screen.getByLabelText('purchases.product'), { target: { value: 'p1' } });
  fireEvent.change(screen.getByLabelText('common.quantity'), { target: { value: '3' } });
  fireEvent.change(screen.getByLabelText('purchases.unitUsd'), { target: { value: '1' } });
};

describe('purchase currency and store day', () => {
  afterEach(() => { vi.useRealTimers(); rate.value = 1.4; });

  it('displays and submits the same stored line amounts and Damascus date', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T22:30:00Z'));
    const submit = vi.fn().mockResolvedValue(undefined);
    render(<PurchaseOrderForm open onClose={vi.fn()} onSubmit={submit} />);
    fillInvoice();
    expect(screen.getAllByText('4.20').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'purchases.createInvoice' }));
    await waitFor(() => expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ order_date: '2026-12-21', total_usd: 3, total_syp: 4.2 }),
      [expect.objectContaining({ quantity: 3, unit_price_usd: 1, unit_price_syp: 1.4 })],
    ));
  });

  it('does not send an invoice without a valid exchange rate', async () => {
    rate.value = 0;
    const submit = vi.fn();
    render(<PurchaseOrderForm open onClose={vi.fn()} onSubmit={submit} />);
    fillInvoice();
    fireEvent.click(screen.getByRole('button', { name: 'purchases.createInvoice' }));
    await screen.findByText('settings.invalidRate');
    expect(submit).not.toHaveBeenCalled();
  });
});
