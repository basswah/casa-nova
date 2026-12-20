import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUpdateProduct } from '../useProducts';

const update = vi.hoisted(() => vi.fn());
const eq = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { from: () => ({ update }) } }));

const Providers = ({ children }: { children: ReactNode }) => {
  const [client] = useState(() => new QueryClient({ defaultOptions: { mutations: { retry: false } } }));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

describe('catalog updates', () => {
  beforeEach(() => {
    update.mockReset().mockReturnValue({ eq });
    eq.mockReset().mockResolvedValue({ error: null });
  });

  it('never sends a stale quantity or immutable fields to the catalog update', async () => {
    const staleProduct = { name: 'Renamed', quantity: 10, id: 'product-1', updated_at: 'old' };
    const { result } = renderHook(() => useUpdateProduct(), { wrapper: Providers });
    await act(async () => { await result.current.mutateAsync({ id: 'product-1', payload: staleProduct }); });
    expect(update).toHaveBeenCalledWith({ name: 'Renamed' });
    expect(eq).toHaveBeenCalledWith('id', 'product-1');
  });
});
