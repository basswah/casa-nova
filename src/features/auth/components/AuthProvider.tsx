import { useEffect } from 'react';
import type { ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { useAppStore } from '@/store/rootStore';

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const queryClient = useQueryClient();
  const setUser = useAppStore((s) => s.setUser);

  useEffect(() => {
    let active = true;
    let authChanged = false;
    let previousUserId = useAppStore.getState().user?.id;

    const syncUser = (user: User | null) => {
      if (!active) return;
      if (previousUserId !== user?.id) queryClient.clear();
      previousUserId = user?.id;
      setUser(user);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      authChanged = true;
      syncUser(session?.user ?? null);
    });

    const restoreUser = async () => {
      try {
        const { data: { user }, error } = await withTimeout(
          supabase.auth.getUser(), DEFAULT_TIMEOUT_MS, 'Supabase getUser',
        );
        if (!authChanged) syncUser(error ? null : user);
      } catch {
        if (!authChanged) syncUser(null);
      }
    };
    void restoreUser();

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [queryClient, setUser]);

  return children;
};
