import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminApi, AccountCreationUncertainError } from '@/lib/admin-api';

const getSession = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession } } }));

describe('admin API transport', () => {
  it('marks a lost account creation response as uncertain', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Network error')));
    await expect(adminApi.createUser({ email: 'a@example.com', password: 'password', displayName: 'A', role: 'cashier' }))
      .rejects.toBeInstanceOf(AccountCreationUncertainError);
  });
  beforeEach(() => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'test-token' } } });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('keeps the request alive until the response body has been read', async () => {
    let requestSignal: AbortSignal | undefined;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, options: RequestInit) => {
      requestSignal = options.signal as AbortSignal;
      return { ok: true, json: async () => {
        await Promise.resolve();
        expect(requestSignal?.aborted).toBe(false);
        return [];
      } };
    }));
    expect(await adminApi.listUsers()).toEqual([]);
    expect(requestSignal?.aborted).toBe(true);
  });

  it('does not call the admin endpoint without a session', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    getSession.mockResolvedValue({ data: { session: null } });
    await expect(adminApi.listUsers()).rejects.toThrow('Not authenticated');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('aborts a hung request when the timeout expires', async () => {
    vi.useFakeTimers();
    let requestSignal: AbortSignal | undefined;
    vi.stubGlobal('fetch', vi.fn((_url: string, options: RequestInit) => {
      requestSignal = options.signal as AbortSignal;
      return new Promise(() => {});
    }));
    const request = expect(adminApi.listUsers()).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(15_000);
    await request;
    expect(requestSignal?.aborted).toBe(true);
  });
});
