import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useNetworkStatus } from '@/lib/use-network-status';

describe('useNetworkStatus', () => {
  afterEach(() => {
    act(() => window.dispatchEvent(new Event('online')));
  });

  it('tracks browser online and offline events', () => {
    const { result } = renderHook(() => useNetworkStatus());
    act(() => window.dispatchEvent(new Event('offline')));
    expect(result.current).toBe(false);
    act(() => window.dispatchEvent(new Event('online')));
    expect(result.current).toBe(true);
  });
});
