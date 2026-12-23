import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { SupplierForm } from '../SupplierForm';

const mutations = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }));
vi.mock('@/lib/operation-actor', () => ({ getOperationActor: () => 'supplier-test-actor' }));
vi.mock('@/features/purchases/hooks/useSuppliers', () => ({
  useCreateSupplier: () => ({ mutateAsync: mutations.create, isPending: false }),
  useUpdateSupplier: () => ({ mutateAsync: mutations.update, isPending: false }),
}));

describe('SupplierForm', () => {
  beforeEach(() => vi.clearAllMocks());
  it('keeps the form open while a save is pending', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    let finish!: () => void;
    mutations.create.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
    render(<I18nextProvider i18n={i18n}><SupplierForm open onClose={close} /></I18nextProvider>);
    await user.type(screen.getByLabelText(i18n.t('supplierForm.supplierName')), 'Supplier');
    await user.click(screen.getByRole('button', { name: /add supplier|create|إضافة|إنشاء/i }));
    await user.click(screen.getByRole('button', { name: i18n.t('common.close') }));
    expect(close).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
  });
  it('reuses the supplier ID when retrying a failed creation', async () => {
    const user = userEvent.setup();
    mutations.create.mockRejectedValueOnce(new Error('Response lost')).mockResolvedValueOnce({});
    render(<I18nextProvider i18n={i18n}><SupplierForm open onClose={vi.fn()} /></I18nextProvider>);
    await user.type(screen.getByLabelText(i18n.t('supplierForm.supplierName')), 'Supplier');
    const submit = screen.getByRole('button', { name: /add supplier|create|إضافة|إنشاء/i });
    await user.click(submit);
    await screen.findByRole('alert');
    await user.click(submit);
    await waitFor(() => expect(mutations.create).toHaveBeenCalledTimes(2));
    expect(mutations.create.mock.calls[0][0].id).toBe(mutations.create.mock.calls[1][0].id);
  });
  it('rejects whitespace names and keeps the form open after a failed save', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(<I18nextProvider i18n={i18n}><SupplierForm open onClose={close} /></I18nextProvider>);
    const name = screen.getByLabelText(i18n.t('supplierForm.supplierName'));
    await user.type(name, '   ');
    await user.click(screen.getByRole('button', { name: /add supplier|create|إضافة|إنشاء/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('supplierForm.nameRequired'));
    expect(mutations.create).not.toHaveBeenCalled();
    await user.clear(name);
    await user.type(name, '  Supplier  ');
    mutations.create.mockRejectedValueOnce(new Error('Save failed'));
    await user.click(screen.getByRole('button', { name: /add supplier|create|إضافة|إنشاء/i }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Save failed'));
    expect(mutations.create).toHaveBeenCalledWith({ id: expect.any(String), name: 'Supplier', contact_info: null });
    expect(close).not.toHaveBeenCalled();
  });
});
