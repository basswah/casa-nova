import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { CartPanel } from '../CartPanel';
import type { CartItem } from '@/types/pos';

const items: CartItem[] = [{ product: { id: 'p1', name: 'Coffee', sku: null, price_usd: 10, price_syp: 1000, quantity: 5, is_consignment: false }, quantity: 2 }];

describe('cart price controls', () => {
  it('names the product and currency and announces the selected currency', async () => {
    await i18n.changeLanguage('en');
    const user = userEvent.setup();
    render(<I18nextProvider i18n={i18n}><CartPanel items={items} totalUsd={20} totalSyp={2000} exchangeRate={100}
      onUpdateQuantity={vi.fn()} onUpdateCustomPrice={vi.fn()} onRemove={vi.fn()} onCheckout={vi.fn()} /></I18nextProvider>);
    const group = screen.getByRole('group', { name: 'Price currency for Coffee' });
    expect(within(group).getByRole('button', { name: 'USD' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(group).getByRole('button', { name: 'SYP' }));
    expect(within(group).getByRole('button', { name: 'SYP' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('spinbutton', { name: 'Price for Coffee (SYP)' })).toHaveValue(1000);
    expect(screen.getByRole('button', { name: 'Increase quantity of Coffee' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Decrease quantity of Coffee' })).toBeEnabled();
  });
});
