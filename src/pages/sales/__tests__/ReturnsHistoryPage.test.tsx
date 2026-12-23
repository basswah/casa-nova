import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { ReturnsHistoryPage } from '../ReturnsHistoryPage';

vi.mock('@/features/sales/hooks/useReturns', () => ({
  useReturns: () => ({
    isLoading: false,
    data: [
      { id: 'new', so_id: 'sale', product_id: 'product', quantity: 1, unit_price_usd: 0.333333,
        unit_price_syp: 333.333333, refund_usd: 0.34, refund_syp: 333.34, reason: '', created_at: '2026-12-20' },
      { id: 'old', so_id: 'sale', product_id: 'product', quantity: 1, unit_price_usd: 1,
        unit_price_syp: 1000, refund_usd: null, refund_syp: null, reason: '', created_at: '2026-12-19' },
    ],
  }),
}));
vi.mock('@/features/inventory/hooks/useProductNames', () => ({
  useProductNames: () => ({ data: [{ id: 'product', name: 'Test product' }] }),
}));

describe('ReturnsHistoryPage', () => {
  it('shows recorded refunds and identifies unverified historical amounts', () => {
    render(
      <MemoryRouter>
        <I18nextProvider i18n={i18n}><ReturnsHistoryPage /></I18nextProvider>
      </MemoryRouter>,
    );
    expect(screen.getAllByText('$0.34').length).toBeGreaterThan(0);
    expect(screen.getByRole('status')).toHaveTextContent(i18n.t('returns.unverifiedRefunds'));
    expect(screen.queryByText('$1.00')).not.toBeInTheDocument();
  });
});
