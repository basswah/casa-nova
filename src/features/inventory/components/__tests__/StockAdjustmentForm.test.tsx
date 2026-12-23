import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { StockAdjustmentForm } from '../StockAdjustmentForm';
import type { Product } from '@/types/inventory';

const product: Product = { id: 'p', name: 'Lamp', sku: null, category_id: null, price_usd: 1,
  price_syp: 100, cost_usd: 1, cost_syp: 100, quantity: 1, is_consignment: false,
  supplier_id: null, created_at: null, updated_at: null };

describe('StockAdjustmentForm', () => {
  it('explains a zero adjustment without sending it', async () => {
    const user = userEvent.setup();
    const submit = vi.fn();
    render(<I18nextProvider i18n={i18n}><StockAdjustmentForm product={product} onClose={vi.fn()} onSubmit={submit} loading={false} /></I18nextProvider>);
    await user.type(screen.getByLabelText(i18n.t('inventory.adjustQuantity')), '0');
    await user.type(screen.getByLabelText(i18n.t('inventory.adjustReason')), 'Count');
    await user.click(screen.getByRole('button', { name: i18n.t('common.save') }));
    expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('inventory.adjustInvalidQuantity'));
    expect(submit).not.toHaveBeenCalled();
  });
});
