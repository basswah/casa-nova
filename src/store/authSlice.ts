import { type StateCreator } from "zustand";
import type { User } from '@supabase/supabase-js';
import { supabase, rememberAuthSession, resetLocalAuthSession, revokeRemoteSession } from '@/lib/supabase';
import { withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { readSignOutNotice, writeSignOutNotice } from '@/lib/signout-notice';
import { clearProductDraft } from '@/features/inventory/services/productDraft';

export interface AuthSlice {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOutNotice: 'local-only' | null;
  signingOut: boolean;
  signOut: () => Promise<'revoked' | 'local-only'>;
  setUser: (user: User | null) => void;
}

export const createAuthSlice: StateCreator<AuthSlice> = (set) => ({
  user: null,
  loading: true,
  signOutNotice: readSignOutNotice(),
  signingOut: false,
  signIn: async (email: string, password: string) => {
    const client = supabase;
    set({ loading: true });
    try {
      const { data, error } = await withTimeout(
        client.auth.signInWithPassword({ email, password }),
        DEFAULT_TIMEOUT_MS,
        'Supabase signInWithPassword'
      );
      if (client !== supabase) throw new Error('The session changed while signing in.');
      if (error) throw new Error(error.message);
      writeSignOutNotice(null);
      rememberAuthSession(data.session);
      set({ user: data.user, loading: false, signOutNotice: null });
    } catch (err) {
      set({ loading: false });
      throw err;
    }
  },
  signOut: async () => {
    let actorId: string | null = null;
    // Persist the unconfirmed state before the network request, including across reloads.
    writeSignOutNotice('local-only');
    set(state => { actorId = state.user?.id ?? null; return { user: null, loading: false, signOutNotice: null, signingOut: true }; });
    clearProductDraft(actorId);
    const previous = resetLocalAuthSession(actorId);
    try {
      await withTimeout(revokeRemoteSession(previous), DEFAULT_TIMEOUT_MS, 'Supabase signOut');
      writeSignOutNotice(null);
      set({ signingOut: false, signOutNotice: null });
      return 'revoked';
    } catch {
      writeSignOutNotice('local-only');
      set({ signingOut: false, signOutNotice: 'local-only' });
      return 'local-only';
    }
  },
  setUser: (user: User | null) => set({ user, loading: false }),
});
