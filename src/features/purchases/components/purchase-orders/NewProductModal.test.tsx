import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { NewProductModal } from './NewProductModal';

const create = vi.hoisted(() => vi.fn());
vi.mock('@/features/inventory/hooks/useCategories', () => ({
  useCategories: () => ({ data: [] }), useCreateCategory: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('@/features/inventory/hooks/useProducts', () => ({ useCreateProduct: () => ({ mutateAsync: create }) }));

describe('new purchase product', () => {
  it('requires explicit prices before creating a catalog item', async () => {
    create.mockResolvedValue({ id: 'p', name: 'Lamp' });
    const onCreated = vi.fn();
    render(<I18nextProvider i18n={i18n}><NewProductModal open onClose={vi.fn()} onCreated={onCreated} exchangeRate={100} /></I18nextProvider>);
    fireEvent.change(screen.getByLabelText(new RegExp(i18n.t('purchases.productName'))), { target: { value: 'Lamp' } });
    const form = document.querySelector('form')!;
    fireEvent.submit(form);
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByText(i18n.t('purchases.productPricesRequired'))).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/cost \(USD\)/i), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText(/price \(USD\)/i), { target: { value: '10' } });
    fireEvent.submit(form);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: 'p', name: 'Lamp' }));
  });
});
