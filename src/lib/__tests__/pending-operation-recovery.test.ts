import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRetryableOperation } from '../use-retryable-operation';

const actor = vi.hoisted(() => ({ id: 'user-a' as string | null }));
vi.mock('@/lib/operation-actor', () => ({ getOperationActor: () => actor.id }));

describe('pending operation recovery', () => {
  beforeEach(() => { actor.id = 'user-a'; sessionStorage.clear(); });

  it('reuses the original ID and payload after a lost response and remount', async () => {
    const execute = vi.fn<(id: string) => Promise<string>>()
      .mockRejectedValueOnce(new Error('response lost')).mockResolvedValueOnce('saved');
    const first = renderHook(() => useRetryableOperation('stock_adjustment'));
    await expect(first.result.current({ delta: 2 }, execute)).rejects.toThrow('response lost');
    first.unmount();
    const restored = renderHook(() => useRetryableOperation('stock_adjustment'));
    await expect(restored.result.current({ delta: 3 }, execute)).rejects.toThrow('unconfirmed');
    await expect(restored.result.current({ delta: 2 }, execute)).resolves.toBe('saved');
    expect(execute.mock.calls[0][0]).toBe(execute.mock.calls[1][0]);
  });

  it('keeps pending operations isolated when the account changes', async () => {
    const execute = vi.fn<(id: string) => Promise<string>>()
      .mockRejectedValueOnce(new Error('lost')).mockResolvedValue('saved');
    const first = renderHook(() => useRetryableOperation('sale'));
    await expect(first.result.current({ items: ['a'] }, execute)).rejects.toThrow();
    first.unmount();
    actor.id = 'user-b';
    const second = renderHook(() => useRetryableOperation('sale'));
    await expect(second.result.current({ items: ['b'] }, execute)).resolves.toBe('saved');
    second.unmount();
    actor.id = 'user-a';
    const restored = renderHook(() => useRetryableOperation('sale'));
    await expect(restored.result.current({ items: ['b'] }, execute)).rejects.toThrow('unconfirmed');
    await expect(restored.result.current({ items: ['a'] }, execute)).resolves.toBe('saved');
    expect(execute.mock.calls[0][0]).toBe(execute.mock.calls[2][0]);
    expect(execute.mock.calls[0][0]).not.toBe(execute.mock.calls[1][0]);
  });

  it('does not send a write when storage cannot persist it', async () => {
    const setItem = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new Error('quota'); });
    const execute = vi.fn();
    const { result } = renderHook(() => useRetryableOperation('sale'));
    try {
      await expect(result.current({ items: [] }, execute)).rejects.toThrow();
      expect(execute).not.toHaveBeenCalled();
    } finally { setItem.mockRestore(); }
  });
});
