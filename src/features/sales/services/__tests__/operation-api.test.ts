import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

import { completeSale, createCustomerReturn, getOperationStatus, OperationUncertainError } from '@/features/sales/services/api';

describe('sales operation RPCs', () => {
  beforeEach(() => rpc.mockReset());

  it('sends the stable operation id with checkout and validates the response', async () => {
    rpc.mockResolvedValue({ data: { success: true, order_id: 'order-1' }, error: null });
    const items = [{ product_id: 'product-1', quantity: 2, unit_price_usd: 3, unit_price_syp: 300 }];

    await expect(completeSale('operation-1', items)).resolves.toEqual({
      success: true,
      order_id: 'order-1',
    });
    expect(rpc).toHaveBeenCalledWith('complete_sale_v2', expect.objectContaining({
      p_operation_id: 'operation-1',
      p_items: items,
    }));
  });

  it('can resolve a timed out checkout by operation id', async () => {
    rpc.mockResolvedValue({ data: { found: true, result: { success: true, order_id: 'order-1' } }, error: null });

    await expect(getOperationStatus('operation-1')).resolves.toEqual({
      found: true,
      result: { success: true, order_id: 'order-1' },
    });
    expect(rpc).toHaveBeenCalledWith('get_operation_status', { p_operation_id: 'operation-1' });
  });

  it('sends a stable operation ID with customer return writes', async () => {
    rpc.mockResolvedValue({ data: { success: true }, error: null });
    await expect(createCustomerReturn('return-op-1', {
      so_id: 'order-1',
      reason: 'Damaged',
      items: [{ item_id: 'line-1', product_id: 'product-1', quantity: 1, unit_price_usd: 3, unit_price_syp: 300 }],
    })).resolves.toEqual({ success: true });
    expect(rpc).toHaveBeenCalledWith('create_return_v2', expect.objectContaining({
      p_operation_id: 'return-op-1',
      p_so_id: 'order-1',
    }));
  });

  it('keeps an uncertain return retryable when neither response nor status is available', async () => {
    rpc.mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce({ data: { found: false }, error: null });
    await expect(createCustomerReturn('return-op-2', {
      so_id: 'order-1',
      reason: 'Damaged',
      items: [{ item_id: 'line-1', product_id: 'product-1', quantity: 1, unit_price_usd: 3, unit_price_syp: 300 }],
    })).rejects.toBeInstanceOf(OperationUncertainError);
  });

  it('rejects malformed or in-band failed checkout results', async () => {
    rpc.mockResolvedValue({ data: { success: false, error: 'Insufficient stock' }, error: null });
    await expect(completeSale('operation-1', [
      { product_id: 'product-1', quantity: 2, unit_price_usd: 3, unit_price_syp: 300 },
    ])).resolves.toMatchObject({ success: false, error: 'Insufficient stock' });

    rpc.mockResolvedValueOnce({ data: { unexpected: true }, error: null })
      .mockResolvedValueOnce({ data: { found: false }, error: null });
    await expect(completeSale('operation-1', [
      { product_id: 'product-1', quantity: 2, unit_price_usd: 3, unit_price_syp: 300 },
    ])).resolves.toMatchObject({ success: false, uncertain: true });
  });

  it('keeps a checkout without an order ID uncertain', async () => {
    rpc.mockResolvedValueOnce({ data: { success: true }, error: null })
      .mockResolvedValueOnce({ data: { found: false }, error: null });
    await expect(completeSale('operation-1', [
      { product_id: 'product-1', quantity: 1, unit_price_usd: 3, unit_price_syp: 300 },
    ])).resolves.toMatchObject({ success: false, uncertain: true });
  });
});
