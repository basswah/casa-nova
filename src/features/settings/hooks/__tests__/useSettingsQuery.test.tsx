import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useSettings } from '../useSettingsQuery';

const { fetchSettings } = vi.hoisted(() => ({ fetchSettings: vi.fn() }));
vi.mock('@/features/settings/services/api', () => ({
  fetchAllSettings: fetchSettings, upsertSetting: vi.fn(), setExchangeRate: vi.fn(),
}));

describe('exchange rate settings', () => {
  it.each(['', ' ', '12bad', 'NaN', 'Infinity', '-1', '0'])('rejects invalid rate %j', async value => {
    fetchSettings.mockResolvedValue([{ key: 'exchange_rate', value }]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result, unmount } = renderHook(() => useSettings(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.exchangeRate).toBe(0);
    unmount();
    client.clear();
  });
});
