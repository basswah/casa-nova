import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Product } from '@/types/inventory';
import { ProductForm } from '../ProductForm';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/features/inventory/hooks/useCategories', () => ({ useCategories: () => ({ data: [] }) }));
vi.mock('@/features/purchases/hooks/useSuppliers', () => ({ useSuppliers: () => ({ data: [] }) }));
vi.mock('@/features/settings/hooks/useSettingsQuery', () => ({ useSettings: () => ({ data: { exchangeRate: 100 } }) }));
vi.mock('@/features/inventory/services/storage', () => ({ uploadProductImage: vi.fn() }));

const product: Product = {
  id: 'product-1', name: 'Original', sku: null, category_id: null, supplier_id: null,
  price_usd: 10, price_syp: 1000, cost_usd: 5, cost_syp: 500, quantity: 10,
  is_consignment: false, created_at: '2026-12-18', updated_at: '2026-12-18',
};

describe('catalog editing', () => {
  it('removes a saved image when the edit is submitted', async () => {
    const submit = vi.fn();
    render(<ProductForm open product={{ ...product, image_url: 'https://example.com/image.png' }}
      onClose={vi.fn()} onSubmit={submit} />);
    fireEvent.click(screen.getByRole('button', { name: 'common.remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'productForm.updateProduct' }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0][0]).toMatchObject({ image_url: null });
  });
  it('submits catalog fields without the quantity from the open form', async () => {
    const submit = vi.fn();
    render(<ProductForm open product={product} onClose={vi.fn()} onSubmit={submit} />);
    expect(screen.getByLabelText('productForm.quantity')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('productForm.productName'), { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'productForm.updateProduct' }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[0][0]).toMatchObject({ name: 'Renamed' });
    expect(submit.mock.calls[0][0]).not.toHaveProperty('quantity');
  });
});
