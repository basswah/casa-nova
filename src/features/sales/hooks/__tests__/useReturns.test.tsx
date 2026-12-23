import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useReturns } from '../useReturns';

const mocks = vi.hoisted(() => ({ requests: [] as string[] }));
vi.mock('@/lib/supabase', () => ({
  supabase: { from: () => {
    let cursor = '';
    const query = {
      select: () => query, order: () => query, limit: () => query,
      or: (value: string) => { cursor = value; return query; },
      then: (resolve: (value: unknown) => void) => {
        mocks.requests.push(cursor);
        const row = { so_id: 'order', product_id: 'product', quantity: 1, unit_price_usd: 2,
          unit_price_syp: 200, refund_usd: 2, refund_syp: 200, reason: '', sales_orders: null };
        const rows = cursor ? [{ ...row, id: 'last', created_at: '2025-01-01' }]
          : Array.from({ length: 500 }, (_, i) => ({ ...row, id: String(i), created_at: '2025-02-01' }));
        return resolve({ data: rows, error: null });
      },
    };
    return query;
  } },
}));

describe('returns pagination', () => {
  it('reads past the first page with a stable cursor', async () => {
    mocks.requests.length = 0;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useReturns(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toHaveLength(501);
    expect(mocks.requests[1]).toContain('id.lt.499');
  });
});
