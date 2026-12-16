import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock('@/lib/supabase', () => ({
  supabase: { rpc },
}));

import { receiveStock } from '../stock';

describe('receiveStock', () => {
  beforeEach(() => rpc.mockReset());

  it('accepts a successful stock movement', async () => {
    rpc.mockResolvedValue({ data: { success: true }, error: null });

    await expect(receiveStock({
      p_product_id: 'product-1',
      p_quantity: 3,
      p_unit_cost_usd: 2,
      p_unit_cost_syp: 200,
    })).resolves.toBeUndefined();
  });

  it('rejects a business failure returned in a successful HTTP response', async () => {
    rpc.mockResolvedValue({
      data: { success: false, error: 'Insufficient stock' },
      error: null,
    });

    await expect(receiveStock({
      p_product_id: 'product-1',
      p_quantity: -4,
      p_unit_cost_usd: 0,
      p_unit_cost_syp: 0,
    })).rejects.toThrow('Insufficient stock');
  });

  it('rejects transport errors', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Network error' } });

    await expect(receiveStock({
      p_product_id: 'product-1',
      p_quantity: 1,
      p_unit_cost_usd: 2,
      p_unit_cost_syp: 200,
    })).rejects.toThrow('Network error');
  });

  it('rejects malformed responses', async () => {
    rpc.mockResolvedValue({ data: null, error: null });

    await expect(receiveStock({
      p_product_id: 'product-1',
      p_quantity: 1,
      p_unit_cost_usd: 2,
      p_unit_cost_syp: 200,
    })).rejects.toThrow('Invalid response from Stock service');
  });
});
