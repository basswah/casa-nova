import { createClient, navigatorLock, processLock, type Session } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
if (!supabaseUrl || !supabaseAnonKey) throw new Error('Missing Supabase environment variables in .env file');

const storageKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
export const authStorageKey = storageKey;
export const authLogoutEventKey = 'casa-nova:auth-logout';
const signedOutKey = 'casa-nova:local-signed-out';
const isLocallySignedOut = () => {
  try { return sessionStorage.getItem(signedOutKey) === '1'; } catch { return false; }
};
let generation = 0;
let session: Session | null = null;
const listeners = new Set<() => void>();
export const subscribeAuthClient = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const rememberAuthSession = (value: Session | null) => { session = value; };
export const isCurrentAuthSession = (value: Session | null) => {
  try {
    if (value && isLocallySignedOut()) return false;
    const stored = localStorage.getItem(storageKey);
    if (!stored) return value === null;
    if (!value) return false;
    const parsed: unknown = JSON.parse(stored);
    return typeof parsed === 'object' && parsed !== null && 'access_token' in parsed
      && parsed.access_token === value.access_token;
  } catch { return false; }
};

const createAuthClient = (owner: number) => {
  // Retired clients keep their own broadcast channel. Storage remains canonical
  // so sessions survive reloads and other tabs can observe changes.
  const clientKey = owner === 0 ? storageKey : `${storageKey}-client-${crypto.randomUUID()}`;
  const canonicalKey = (key: string) => key === clientKey || key.startsWith(clientKey + '-')
    ? storageKey + key.slice(clientKey.length) : key;
  return createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    storageKey: clientKey,
    lock: (_name, timeout, work) => {
      const lock = typeof navigator !== 'undefined' && navigator.locks ? navigatorLock : processLock;
      return lock(`lock:${storageKey}`, timeout, work);
    },
    storage: {
      getItem: key => owner === generation && !(canonicalKey(key) === storageKey && isLocallySignedOut()) ? localStorage.getItem(canonicalKey(key)) : null,
      setItem: (key, value) => {
        if (owner !== generation) return;
        localStorage.setItem(canonicalKey(key), value);
        if (canonicalKey(key) === storageKey) {
          try { sessionStorage.removeItem(signedOutKey); } catch { /* Storage may be disabled. */ }
        }
      },
      removeItem: key => { if (owner === generation) localStorage.removeItem(canonicalKey(key)); },
    },
  },
  });
};
export let supabase = createAuthClient(generation);

// Detach the old client before any late refresh can restore its session.
export const resetLocalAuthSession = (actorId: string | null, clearStorage = true) => {
  const previous = supabase;
  const token = session?.access_token ?? null;
  generation++;
  session = null;
  try { sessionStorage.setItem(signedOutKey, '1'); } catch { /* Storage may be disabled. */ }
  let storageCleared = true;
  if (clearStorage) {
    try {
      for (const key of [storageKey, `${storageKey}-code-verifier`, `${storageKey}-user`]) localStorage.removeItem(key);
      if (actorId) localStorage.setItem(authLogoutEventKey, JSON.stringify({ actorId, nonce: crypto.randomUUID() }));
    } catch { storageCleared = false; }
  }
  void previous.auth.stopAutoRefresh().catch(() => {});
  supabase = createAuthClient(generation);
  listeners.forEach(listener => listener());
  return { client: previous, token, storageCleared };
};

export const revokeRemoteSession = async (previous: ReturnType<typeof resetLocalAuthSession>) => {
  if (!previous.token) throw new Error('The previous session could not be verified.');
  const { error } = await previous.client.auth.admin.signOut(previous.token, 'global');
  if (error) throw new Error(error.message);
  if (!previous.storageCleared) throw new Error('Local session storage could not be cleared.');
};
