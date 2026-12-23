import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useUnsavedCartWarning } from './useUnsavedCartWarning';

describe('unsaved cart warning', () => {
  it('warns only while there is an unsent cart', () => {
    const { rerender, unmount } = renderHook(({ dirty }) => useUnsavedCartWarning(dirty), { initialProps: { dirty: true } });
    const attempt = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(attempt()).toBe(true);
    rerender({ dirty: false });
    expect(attempt()).toBe(false);
    unmount();
    expect(attempt()).toBe(false);
  });
});
