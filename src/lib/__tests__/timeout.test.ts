import { afterEach, describe, expect, it, vi } from 'vitest';
import { withTimeout } from '../supabase-utils';

describe('request timeout', () => {
  afterEach(() => vi.useRealTimers());
  it('clears the timer when a request settles', async () => {
    vi.useFakeTimers();
    await expect(withTimeout(Promise.resolve('ok'), 1000)).resolves.toBe('ok');
    expect(vi.getTimerCount()).toBe(0);
    await expect(withTimeout(Promise.reject(new Error('failed')), 1000)).rejects.toThrow('failed');
    expect(vi.getTimerCount()).toBe(0);
  });
  it('still rejects a hung request', async () => {
    vi.useFakeTimers();
    const request = withTimeout(new Promise(() => {}), 1000, 'Catalog');
    const assertion = expect(request).rejects.toThrow('Catalog timed out');
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
  });
});
