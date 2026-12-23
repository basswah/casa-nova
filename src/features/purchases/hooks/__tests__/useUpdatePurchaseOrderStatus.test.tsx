import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useUpdatePurchaseOrderStatus } from '../useUpdatePurchaseOrderStatus';

const api = vi.hoisted(() => ({ rpc: vi.fn(), retry: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: api.rpc } }));
vi.mock('@/lib/use-retryable-operation', () => ({ useRetryableOperation: () => api.retry }));

describe('purchase cancellation', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.retry.mockImplementation((_payload, execute) => execute('operation-1'));
  });
  const setup = () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    return renderHook(() => useUpdatePurchaseOrderStatus(), { wrapper });
  };
  it('cancels through the idempotent RPC with the saved operation ID', async () => {
    api.rpc.mockResolvedValue({ data: { success: true, order_id: 'order-1' }, error: null });
    const { result } = setup();
    await act(async () => { await result.current.mutateAsync({ id: 'order-1', status: 'cancelled' }); });
    expect(api.retry).toHaveBeenCalledWith({ id: 'order-1' }, expect.any(Function));
    expect(api.rpc).toHaveBeenCalledWith('cancel_pending_purchase_order', { p_operation_id: 'operation-1', p_order_id: 'order-1' });
  });
  it('keeps transport failures unconfirmed', async () => {
    api.rpc.mockResolvedValue({ data: null, error: { message: 'Network failed' } });
    const { result } = setup();
    await act(async () => {
      await expect(result.current.mutateAsync({ id: 'order-1', status: 'cancelled' })).rejects.toThrow('Network failed');
    });
  });
});
