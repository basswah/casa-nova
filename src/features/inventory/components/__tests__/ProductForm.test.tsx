import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Product } from '@/types/inventory';
import { ProductForm } from '../ProductForm';
import { useAppStore } from '@/store/rootStore';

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
  it('requires a restored draft image to be reselected or removed', async () => {
    sessionStorage.setItem('casa-nova:product-draft:v1:draft-user', JSON.stringify({
      sku: 'GEN-ABCDE', values: { name: 'Image draft', price_usd: 10, cost_usd: 5, quantity: 1 },
      imageNeedsReselection: true,
    }));
    useAppStore.setState({ user: { id: 'draft-user' } as never });
    const form = render(<ProductForm open onClose={vi.fn()} onSubmit={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('productForm.draftImageReselect');
    fireEvent.click(screen.getByRole('button', { name: 'common.remove' }));
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    form.unmount();
    useAppStore.setState({ user: null });
  });
  it('restores a user-scoped draft after remount and clears it on discard', async () => {
    useAppStore.setState({ user: { id: 'draft-user' } as never });
    const props = { onClose: vi.fn(), onSubmit: vi.fn() };
    const first = render(<ProductForm open {...props} />);
    fireEvent.change(screen.getByLabelText('productForm.productName'), { target: { value: 'Saved draft' } });
    await waitFor(() => expect(sessionStorage.getItem('casa-nova:product-draft:v1:draft-user')).toContain('Saved draft'));
    first.unmount();
    useAppStore.setState({ user: { id: 'other-user' } as never });
    const other = render(<ProductForm open {...props} />);
    expect(screen.getByLabelText('productForm.productName')).toHaveValue('');
    other.unmount();
    useAppStore.setState({ user: { id: 'draft-user' } as never });
    const restored = render(<ProductForm open {...props} />);
    expect(screen.getByLabelText('productForm.productName')).toHaveValue('Saved draft');
    fireEvent.click(screen.getByRole('button', { name: 'productForm.discardDraft' }));
    await waitFor(() => expect(sessionStorage.getItem('casa-nova:product-draft:v1:draft-user')).toBeNull());
    restored.unmount();
    useAppStore.setState({ user: null });
  });
  it('keeps a new product draft when closed and clears it only on discard', async () => {
    const props = { onClose: vi.fn(), onSubmit: vi.fn() };
    const { rerender } = render(<ProductForm open {...props} />);
    fireEvent.change(screen.getByLabelText('productForm.productName'), { target: { value: 'Draft lamp' } });
    rerender(<ProductForm open={false} {...props} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    rerender(<ProductForm open {...props} />);
    expect(screen.getByLabelText('productForm.productName')).toHaveValue('Draft lamp');
    fireEvent.click(screen.getByRole('button', { name: 'productForm.discardDraft' }));
    expect(screen.getByLabelText('productForm.productName')).toHaveValue('');
  });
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
