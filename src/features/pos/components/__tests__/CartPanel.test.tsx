import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { CartPanel } from '../CartPanel';
import type { CartItem } from '@/types/pos';

const mockItem: CartItem = {
  product: {
    id: 'prod-1',
    name: 'Espresso Beans',
    sku: 'ESP-001',
    price_usd: 25.00,
    price_syp: 312500,
    quantity: 10,
    is_consignment: false,
  },
  quantity: 2,
};

const mockItemWithCustomPrice: CartItem = {
  product: {
    id: 'prod-2',
    name: 'Latte Cup',
    sku: 'LAT-002',
    price_usd: 10.00,
    price_syp: 125000,
    quantity: 20,
    is_consignment: false,
  },
  quantity: 3,
  customPriceUsd: 12.00,
  customPriceSyp: 150000,
};

describe('CartPanel', () => {
  const defaultProps = {
    items: [] as CartItem[],
    totalUsd: 0,
    totalSyp: 0,
    exchangeRate: 15000,
    canEditPrices: true,
    onUpdateQuantity: vi.fn(),
    onUpdateCustomPrice: vi.fn(),
    onRemove: vi.fn(),
    onCheckout: vi.fn(),
  };

  const renderPanel = (props = {}) => {
    return render(
      <I18nextProvider i18n={i18n}>
        <CartPanel {...defaultProps} {...props} />
      </I18nextProvider>
    );
  };

  it('shows empty cart message when no items', () => {
    renderPanel();
    expect(screen.getByText(i18n.t('pos.cartEmpty'))).toBeInTheDocument();
  });

  it('shows checkout errors inside the cart', () => {
    renderPanel({ items: [mockItem], error: 'Sale rejected' });
    expect(screen.getByRole('alert')).toHaveTextContent('Sale rejected');
  });

  it('displays cart title with item count', () => {
    renderPanel({ items: [mockItem] });
    expect(screen.getByText(i18n.t('pos.cart', { count: 1 }))).toBeInTheDocument();
  });

  it('renders item name', () => {
    renderPanel({ items: [mockItem] });
    expect(screen.getByText('Espresso Beans')).toBeInTheDocument();
  });

  it('displays USD total', () => {
    renderPanel({ items: [mockItem], totalUsd: 50.00 });
    expect(screen.getByText('$50.00')).toBeInTheDocument();
  });

  it('displays SYP total', () => {
    renderPanel({ items: [mockItem], totalSyp: 625000 });
    expect(screen.getByText('625,000 ل.س')).toBeInTheDocument();
  });

  it('displays exchange rate when > 0', () => {
    renderPanel({ items: [mockItem], exchangeRate: 15000 });
    expect(screen.getByText(i18n.t('pos.rateValue', { rate: '15,000' }))).toBeInTheDocument();
  });

  it('shows an error and blocks checkout when the exchange rate is unavailable', () => {
    renderPanel({ items: [mockItem], exchangeRate: 0 });
    expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('settings.rateUnavailable'));
    expect(screen.getByRole('button', { name: /complete sale/i })).toBeDisabled();
  });

  it('disables checkout when cart is empty', () => {
    renderPanel();
    const btn = screen.getByRole('button', { name: /complete sale/i });
    expect(btn).toBeDisabled();
  });

  it('enables checkout when cart has items', () => {
    renderPanel({ items: [mockItem] });
    const btn = screen.getByRole('button', { name: /complete sale/i });
    expect(btn).toBeEnabled();
  });

  it('calls onCheckout when checkout button clicked', async () => {
    const onCheckout = vi.fn();
    const user = userEvent.setup();
    renderPanel({ items: [mockItem], onCheckout });
    await user.click(screen.getByRole('button', { name: /complete sale/i }));
    expect(onCheckout).toHaveBeenCalledTimes(1);
  });

  it('calls onRemove when remove button clicked', async () => {
    const onRemove = vi.fn();
    const user = userEvent.setup();
    renderPanel({ items: [mockItem], onRemove });
    const removeBtn = screen.getByRole('button', { name: i18n.t('pos.removeItem') });
    await user.click(removeBtn);
    expect(onRemove).toHaveBeenCalledWith('prod-1');
  });

  it('shows custom price indicator when custom price is set', () => {
    renderPanel({ items: [mockItemWithCustomPrice] });
    expect(screen.getByText(i18n.t('pos.customPriceActive'))).toBeInTheDocument();
  });

  it('shows processing text when loading', () => {
    renderPanel({ items: [mockItem], loading: true });
    expect(screen.getByText(i18n.t('pos.processing'))).toBeInTheDocument();
  });

  it('disables checkout when loading', () => {
    renderPanel({ items: [mockItem], loading: true });
    const btn = screen.getByRole('button', { name: /processing/i });
    expect(btn).toBeDisabled();
  });
});
