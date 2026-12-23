import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OperationRejected, useRetryableOperation } from '../use-retryable-operation';
vi.mock('@/lib/operation-actor', () => ({ getOperationActor: () => 'test-user' }));

describe('retryable purchase operations', () => {
  it('shares an in-flight request when submitted twice', async () => {
    const { result } = renderHook(() => useRetryableOperation('purchase_invoice'));
    let finish!: (value: string) => void;
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    const execute = vi.fn(() => new Promise<string>(resolve => { finish = resolve; started(); }));
    const first = result.current({ quantity: 1 }, execute);
    const second = result.current({ quantity: 1 }, execute);
    await ready;
    expect(execute).toHaveBeenCalledTimes(1);
    finish('saved');
    await expect(Promise.all([first, second])).resolves.toEqual(['saved', 'saved']);
  });

  it('reuses the ID after an uncertain result and rejects changed details', async () => {
    const { result } = renderHook(() => useRetryableOperation('purchase_invoice'));
    const execute = vi.fn<(id: string) => Promise<string>>()
      .mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce('saved');
    await expect(result.current({ quantity: 1 }, execute)).rejects.toThrow('timeout');
    await expect(result.current({ quantity: 2 }, execute)).rejects.toThrow('unconfirmed');
    await expect(result.current({ quantity: 1 }, execute)).resolves.toBe('saved');
    expect(execute.mock.calls[0][0]).toBe(execute.mock.calls[1][0]);
  });

  it('allows a new ID after a confirmed business rejection', async () => {
    const { result } = renderHook(() => useRetryableOperation('purchase_invoice'));
    const execute = vi.fn<(id: string) => Promise<string>>()
      .mockRejectedValueOnce(new OperationRejected('invalid')).mockResolvedValueOnce('saved');
    await expect(result.current({ quantity: 1 }, execute)).rejects.toThrow('invalid');
    await expect(result.current({ quantity: 2 }, execute)).resolves.toBe('saved');
    expect(execute.mock.calls[0][0]).not.toBe(execute.mock.calls[1][0]);
  });
});
