import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OperationRejected } from '@/lib/use-retryable-operation';
import { createPurchaseReturn } from '../stock';
import type { NewPurchaseReturn } from '@/types/purchases';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

const payload: NewPurchaseReturn = {
  product_id: '10000000-0000-4000-8000-000000000005', po_id: null,
  quantity: 2, unit_price_usd: 10, unit_price_syp: 125000,
  reason: 'Damaged packaging', created_by: null,
};

describe('purchase return response', () => {
  beforeEach(() => rpc.mockReset());

  it('recognizes a definitive SQL rejection without a return record', async () => {
    rpc.mockResolvedValue({ data: { success: false, error: 'Insufficient stock' }, error: null });
    await expect(createPurchaseReturn('operation-id', payload)).rejects.toBeInstanceOf(OperationRejected);
    await expect(createPurchaseReturn('operation-id', payload)).rejects.toThrow('Insufficient stock');
  });

  it('rejects a malformed success without treating it as a definitive rejection', async () => {
    rpc.mockResolvedValue({ data: { success: true }, error: null });
    await expect(createPurchaseReturn('operation-id', payload)).rejects.not.toBeInstanceOf(OperationRejected);
  });
});
