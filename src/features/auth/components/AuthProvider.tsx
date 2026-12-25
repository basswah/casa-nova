import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import {
  supabase, subscribeAuthClient, rememberAuthSession, resetLocalAuthSession, authLogoutEventKey, authStorageKey, isCurrentAuthSession,
} from '@/lib/supabase';
import { withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { useAppStore } from '@/store/rootStore';

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const queryClient = useQueryClient();
  const setUser = useAppStore((s) => s.setUser);
  const [generation, setGeneration] = useState(0);

  useEffect(() => subscribeAuthClient(() => setGeneration(value => value + 1)), []);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== authLogoutEventKey || !event.newValue) return;
      try {
        const detail: unknown = JSON.parse(event.newValue);
        const user = useAppStore.getState().user;
        if (!user || typeof detail !== 'object' || detail === null || !('actorId' in detail) || detail.actorId !== user.id) return;
        setUser(null);
        resetLocalAuthSession(user.id, false);
      } catch { /* Ignore unrelated or malformed storage events. */ }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [setUser]);

  useEffect(() => {
    const client = supabase;
    let active = true;
    let authChanged = false;
    let previousUserId = useAppStore.getState().user?.id;

    const syncUser = (user: User | null) => {
      if (!active) return;
      if (previousUserId !== user?.id) queryClient.clear();
      previousUserId = user?.id;
      setUser(user);
    };

    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      if (client !== supabase || !isCurrentAuthSession(session)) return;
      authChanged = true;
      rememberAuthSession(session);
      syncUser(session?.user ?? null);
    });

    const syncStorage = (event: StorageEvent) => {
      if (event.key !== authStorageKey || client !== supabase) return;
      if (!event.newValue) {
        const user = useAppStore.getState().user;
        syncUser(null);
        if (user) resetLocalAuthSession(user.id, false);
        return;
      }
      try { sessionStorage.removeItem('casa-nova:local-signed-out'); } catch { return; }
      void client.auth.getSession().then(({ data }) => {
        if (client !== supabase) return;
        rememberAuthSession(data.session);
        syncUser(data.session?.user ?? null);
      }).catch(() => { /* A later auth event can restore the session. */ });
    };
    window.addEventListener('storage', syncStorage);

    const restoreUser = async () => {
      try {
        const { data: { user }, error } = await withTimeout(
          client.auth.getUser(), DEFAULT_TIMEOUT_MS, 'Supabase getUser',
        );
        if (!authChanged && client === supabase) syncUser(error ? null : user);
      } catch {
        if (!authChanged && client === supabase) syncUser(null);
      }
    };
    void restoreUser();

    return () => {
      active = false;
      window.removeEventListener('storage', syncStorage);
      subscription.unsubscribe();
    };
  }, [queryClient, setUser, generation]);

  return children;
};
