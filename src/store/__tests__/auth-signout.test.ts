import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../rootStore';

const auth = vi.hoisted(() => ({ revokeRemoteSession: vi.fn(), resetLocalAuthSession: vi.fn() }));
vi.mock('@/lib/supabase', () => ({
  supabase: { auth: {} },
  resetLocalAuthSession: auth.resetLocalAuthSession,
  revokeRemoteSession: auth.revokeRemoteSession,
}));

describe('sign out', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ user: { id: 'user-a' } as never, loading: false });
  });
  it('ends the local session and reports remote revocation failure', async () => {
    auth.revokeRemoteSession.mockRejectedValue(new Error('Unavailable'));
    await expect(useAppStore.getState().signOut()).resolves.toBe('local-only');
    expect(useAppStore.getState().user).toBeNull();
    expect(auth.resetLocalAuthSession).toHaveBeenCalled();
  });
  it('ends the local session even when the network hangs', async () => {
    vi.useFakeTimers();
    try {
      auth.revokeRemoteSession.mockReturnValue(new Promise(() => {}));
      const result = useAppStore.getState().signOut();
      expect(useAppStore.getState().user).toBeNull();
      expect(sessionStorage.getItem('casa-nova:signout-notice')).toBe('local-only');
      await vi.runAllTimersAsync();
      await expect(result).resolves.toBe('local-only');
      expect(auth.resetLocalAuthSession).toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it('clears the warning after confirmed remote revocation', async () => {
    auth.revokeRemoteSession.mockResolvedValue(undefined);
    await expect(useAppStore.getState().signOut()).resolves.toBe('revoked');
    expect(sessionStorage.getItem('casa-nova:signout-notice')).toBeNull();
    expect(useAppStore.getState().signOutNotice).toBeNull();
  });
});
