import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StoreInfoSection } from './StoreInfoSection';
import { ExchangeRateSection } from './ExchangeRateSection';

const state = vi.hoisted(() => ({
  settings: { data: undefined, isLoading: true, error: null, refetch: vi.fn() },
  mutate: vi.fn(),
}));
vi.mock('@/features/settings/hooks/useSettingsQuery', () => ({
  useSettings: () => state.settings,
  useUpdateStoreInfo: () => ({ mutateAsync: vi.fn() }),
  useUpdateExchangeRate: () => ({ mutateAsync: state.mutate }),
  useCatalogRepriceImpact: () => ({ isSuccess: true, isFetching: false, data: 2 }),
}));
describe('settings read safety', () => {
  it('prevents saving before settings are loaded', () => {
    render(<><StoreInfoSection /><ExchangeRateSection /></>);
    for (const button of screen.getAllByRole('button', { name: /save/i })) expect(button).toBeDisabled();
  });
});


it('reviews the catalog impact before changing the exchange rate', async () => {
  const { default: userEvent } = await import('@testing-library/user-event');
  const user = userEvent.setup();
  const mutate = state.mutate;
  mutate.mockResolvedValue(2);
  state.settings.data = { exchangeRate: 12500 } as never;
  render(<ExchangeRateSection />);
  await user.clear(screen.getByRole('spinbutton', { name: /exchange rate/i }));
  await user.type(screen.getByRole('spinbutton', { name: /exchange rate/i }), '13000');
  await user.click(screen.getByRole('button', { name: /save/i }));
  expect(mutate).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /confirm/i }));
  expect(mutate).toHaveBeenCalledWith({ rate: 13000, expected: 12500 });
  state.settings.data = undefined;
});

it('blocks saving a store draft when the server values changed', async () => {
  const { default: userEvent } = await import('@testing-library/user-event');
  const user = userEvent.setup();
  state.settings.data = { storeName: 'Original', storeAddress: 'Address', exchangeRate: 12500 } as never;
  const view = render(<StoreInfoSection />);
  await user.clear(screen.getByLabelText(/store name/i));
  await user.type(screen.getByLabelText(/store name/i), 'Draft');
  state.settings.data = { storeName: 'Changed elsewhere', storeAddress: 'Address', exchangeRate: 12500 } as never;
  view.rerender(<StoreInfoSection />);
  expect(screen.getByRole('button', { name: /save/i })).toBeDisabled();
  expect(screen.getByRole('alert')).toBeInTheDocument();
  state.settings.data = undefined;
});

it('requires a fresh read after an unconfirmed rate save', async () => {
  const { default: userEvent } = await import('@testing-library/user-event');
  const user = userEvent.setup();
  state.settings.data = { exchangeRate: 12500 } as never;
  state.mutate.mockRejectedValueOnce(new Error('Connection lost'));
  state.settings.refetch.mockResolvedValueOnce({ isSuccess: true });
  render(<ExchangeRateSection />);
  await user.clear(screen.getByRole('spinbutton', { name: /exchange rate/i }));
  await user.type(screen.getByRole('spinbutton', { name: /exchange rate/i }), '13000');
  await user.click(screen.getByRole('button', { name: /save/i }));
  await user.click(screen.getByRole('button', { name: /confirm/i }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/could not be confirmed/i);
  expect(screen.getByRole('button', { name: /save/i })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: /check latest/i }));
  expect(state.settings.refetch).toHaveBeenCalled();
  state.settings.data = undefined;
});
