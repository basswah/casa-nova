import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useUpdatePurchaseOrderStatus } from '../useUpdatePurchaseOrderStatus';

const api = vi.hoisted(() => ({
  from: vi.fn(), update: vi.fn(), eq: vi.fn(), select: vi.fn(), maybeSingle: vi.fn(),
}));
vi.mock('@/lib/supabase', () => ({ supabase: { from: api.from } }));

describe('purchase status update', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.from.mockReturnValue(api);
    api.update.mockReturnValue(api);
    api.eq.mockReturnValue(api);
    api.select.mockReturnValue(api);
  });

  const setup = () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    return renderHook(() => useUpdatePurchaseOrderStatus(), { wrapper });
  };

  it('only updates rows still pending at the time of cancellation', async () => {
    api.maybeSingle.mockResolvedValue({ data: {
      id: 'order-1', supplier_id: null, order_date: '2026-12-18',
      total_usd: 10, total_syp: 1000, status: 'cancelled', created_at: '2026-12-18T12:00:00Z',
    }, error: null });
    const { result } = setup();
    await act(async () => { await result.current.mutateAsync({ id: 'order-1', status: 'cancelled' }); });
    expect(api.from).toHaveBeenCalledWith('purchase_orders');
    expect(api.update).toHaveBeenCalledWith({ status: 'cancelled' });
    expect(api.eq).toHaveBeenCalledWith('id', 'order-1');
    expect(api.eq).toHaveBeenCalledWith('status', 'pending');
  });

  it('reports a changed or inaccessible invoice as a failure', async () => {
    api.maybeSingle.mockResolvedValue({ data: null, error: null });
    const { result } = setup();
    await act(async () => {
      await expect(result.current.mutateAsync({ id: 'order-1', status: 'cancelled' })).rejects.toThrow();
    });
  });
});
