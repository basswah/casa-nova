import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { AuthProvider } from '@/features/auth/components/AuthProvider';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useAppStore } from '@/store/rootStore';

const auth = vi.hoisted(() => ({
  getUser: vi.fn(),
  onAuthStateChange: vi.fn(),
  unsubscribe: vi.fn(),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: { auth },
  subscribeAuthClient: () => () => {},
  rememberAuthSession: vi.fn(),
  isCurrentAuthSession: () => true,
  resetLocalAuthSession: vi.fn(),
  authLogoutEventKey: 'casa-nova:auth-logout',
  authStorageKey: 'test-auth-token',
}));

const user: User = {
  id: 'admin-id', email: 'admin@example.com', app_metadata: {},
  user_metadata: {}, aud: 'authenticated', created_at: '',
};

const AuthStatus = () => {
  const { user, loading } = useAuth();
  return <span>{loading ? 'restoring' : user?.id ?? 'signed-out'}</span>;
};

describe('AuthProvider', () => {
  let listener: (event: AuthChangeEvent, session: Session | null) => void;
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({ user: null, loading: true });
    auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    auth.onAuthStateChange.mockImplementation((callback: typeof listener) => {
      listener = callback;
      return { data: { subscription: { unsubscribe: auth.unsubscribe } } };
    });
  });

  const mount = (client = new QueryClient()) => ({
    client,
    ...render(<QueryClientProvider client={client}>
      <AuthProvider><AuthStatus /><AuthStatus /></AuthProvider>
    </QueryClientProvider>),
  });

  it('finishes restoring on a direct visit without a session and subscribes once', async () => {
    mount();
    await waitFor(() => expect(screen.getAllByText('signed-out')).toHaveLength(2));
    expect(auth.onAuthStateChange).toHaveBeenCalledTimes(1);
    expect(auth.getUser).toHaveBeenCalledTimes(1);
  });

  it('restores an existing session', async () => {
    auth.getUser.mockResolvedValue({ data: { user }, error: null });
    mount();
    await waitFor(() => expect(useAppStore.getState().user).toEqual(user));
    expect(useAppStore.getState().loading).toBe(false);
  });

  it('unblocks login when restoring the session fails', async () => {
    auth.getUser.mockRejectedValue(new Error('offline'));
    mount();
    await waitFor(() => expect(useAppStore.getState().loading).toBe(false));
    expect(useAppStore.getState().user).toBeNull();
  });

  it('ignores an old restore response after a newer login event', async () => {
    let finishRestore!: (value: { data: { user: null }; error: null }) => void;
    auth.getUser.mockReturnValue(new Promise(resolve => { finishRestore = resolve; }));
    mount();
    act(() => listener('SIGNED_IN', { user } as Session));
    await act(async () => finishRestore({ data: { user: null }, error: null }));
    expect(useAppStore.getState().user).toEqual(user);
  });

  it('clears cached data on logout and preserves it on token refresh', async () => {
    auth.getUser.mockResolvedValue({ data: { user }, error: null });
    const { client } = mount();
    await waitFor(() => expect(useAppStore.getState().user).toEqual(user));
    client.setQueryData(['profile', user.id], { role: 'admin' });
    client.setQueryData(['dashboard'], { revenue: 100 });
    act(() => listener('TOKEN_REFRESHED', { user } as Session));
    expect(client.getQueryData(['dashboard'])).toEqual({ revenue: 100 });
    act(() => listener('SIGNED_OUT', null));
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    expect(useAppStore.getState().user).toBeNull();
  });

  it('does not apply a restore result after unmounting', async () => {
    let finishRestore!: (value: { data: { user: User }; error: null }) => void;
    auth.getUser.mockReturnValue(new Promise(resolve => { finishRestore = resolve; }));
    const { unmount } = mount();
    unmount();
    await act(async () => finishRestore({ data: { user }, error: null }));
    expect(auth.unsubscribe).toHaveBeenCalledOnce();
    expect(useAppStore.getState().user).toBeNull();
  });
});
