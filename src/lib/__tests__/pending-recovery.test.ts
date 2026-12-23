import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runPendingOperation, readPendingOperation, finishPendingOperation, OperationRejected, PendingStorageError } from '../pending-operations';
import { checkPendingOperation, retryPendingOperation } from '../pending-recovery';

const mocks = vi.hoisted(() => ({
  actor: 'user-a' as string | null,
  rpc: vi.fn(),
  sale: vi.fn(),
}));
vi.mock('../operation-actor', () => ({ getOperationActor: () => mocks.actor }));
vi.mock('../supabase', () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock('@/features/sales/services/api', () => ({
  completeSale: mocks.sale,
  OperationUncertainError: class extends Error {},
}));

const payload = {
  items: [{ product_id: 'product-1', quantity: 1, unit_price_usd: 2, unit_price_syp: 3 }],
  paymentMethod: 'cash',
};
const leavePending = async () => {
  await expect(runPendingOperation('user-a', 'sale', payload, async () => {
    throw new Error('Response lost');
  })).rejects.toThrow('Response lost');
  return (await readPendingOperation('user-a', 'sale'))!;
};

describe('restored operation status', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.actor = 'user-a';
    sessionStorage.clear();
  });

  it('confirms a pending purchase cancellation using its typed status', async () => {
    await expect(runPendingOperation('user-a', 'purchase_order_cancel', { id: 'order-1' }, async () => {
      throw new Error('Response lost');
    })).rejects.toThrow('Response lost');
    const record = (await readPendingOperation('user-a', 'purchase_order_cancel'))!;
    mocks.rpc.mockResolvedValue({ data: { found: true, result: { success: true, order_id: 'order-1' } }, error: null });
    await expect(checkPendingOperation(record)).resolves.toBe('confirmed');
    expect(mocks.rpc).toHaveBeenCalledWith('get_operation_status', {
      p_operation_id: record.id, p_operation_type: 'purchase_order_cancel',
    });
    expect(await readPendingOperation('user-a', 'purchase_order_cancel')).toBeNull();
  });

  it('confirms a committed sale without sending it again', async () => {
    const record = await leavePending();
    mocks.rpc.mockResolvedValue({ data: { found: true, result: { success: true, order_id: 'order-1' } }, error: null });
    await expect(checkPendingOperation(record)).resolves.toBe('confirmed');
    expect(mocks.rpc).toHaveBeenCalledWith('get_operation_status', {
      p_operation_id: record.id, p_operation_type: 'sale',
    });
    expect(await readPendingOperation('user-a', 'sale')).toBeNull();
    expect(mocks.sale).not.toHaveBeenCalled();
  });

  it('retries an unknown sale with the stored ID and original details', async () => {
    const record = await leavePending();
    mocks.rpc.mockResolvedValue({ data: { found: false }, error: null });
    mocks.sale.mockResolvedValue({ success: true, order_id: 'order-1' });
    await expect(retryPendingOperation(record)).resolves.toBe('confirmed');
    expect(mocks.sale).toHaveBeenCalledWith(record.id, payload.items, 'cash');
    expect(await readPendingOperation('user-a', 'sale')).toBeNull();
  });

  it('does not retry if the account changes while checking status', async () => {
    const record = await leavePending();
    mocks.rpc.mockImplementationOnce(async () => {
      mocks.actor = 'user-b';
      return { data: { found: false }, error: null };
    });
    await expect(retryPendingOperation(record)).rejects.toThrow('account changed');
    expect(mocks.sale).not.toHaveBeenCalled();
    expect(await readPendingOperation('user-a', 'sale')).toEqual(record);
  });

  it('never creates a new ID when a saved operation was resolved during the status check', async () => {
    const record = await leavePending();
    mocks.rpc.mockImplementationOnce(async () => {
      await finishPendingOperation(record, 'success');
      return { data: { found: false }, error: null };
    });
    await expect(retryPendingOperation(record)).rejects.toThrow('already been resolved');
    expect(mocks.sale).not.toHaveBeenCalled();
    expect(await readPendingOperation('user-a', 'sale')).toBeNull();
  });

  it('retains malformed status responses and removes definitive rejections', async () => {
    const record = await leavePending();
    mocks.rpc.mockResolvedValueOnce({ data: { found: true, result: { success: true } }, error: null });
    await expect(checkPendingOperation(record)).rejects.toThrow();
    expect(await readPendingOperation('user-a', 'sale')).toEqual(record);
    mocks.rpc.mockResolvedValueOnce({ data: { found: true, result: { success: false, error: 'Denied' } }, error: null });
    await expect(checkPendingOperation(record)).resolves.toBe('rejected');
    expect(await readPendingOperation('user-a', 'sale')).toBeNull();
  });

  it('clears a definitive local rejection and deduplicates simultaneous requests', async () => {
    let reject!: (error: Error) => void;
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    const execute = vi.fn(() => new Promise<string>((_, rejectRequest) => { reject = rejectRequest; started(); }));
    const first = runPendingOperation('user-a', 'sale', payload, execute);
    const second = runPendingOperation('user-a', 'sale', payload, execute);
    const results = Promise.allSettled([first, second]);
    await ready;
    reject(new OperationRejected('Denied'));
    await results;
    expect(execute).toHaveBeenCalledTimes(1);
    expect(await readPendingOperation('user-a', 'sale')).toBeNull();
  });

  it('keeps the saved ID when removing a confirmed result fails', async () => {
    const remove = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(() => { throw new Error('storage unavailable'); });
    try {
      const request = runPendingOperation('user-a', 'sale', payload, async () => ({ success: true }));
      await expect(request).rejects.toMatchObject({ resultConfirmed: true });
      expect(await readPendingOperation('user-a', 'sale')).not.toBeNull();
      await expect(request).rejects.toBeInstanceOf(PendingStorageError);
    } finally { remove.mockRestore(); }
  });
});
