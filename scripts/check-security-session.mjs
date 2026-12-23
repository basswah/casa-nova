// Verify the installed SDK's remote revocation error with synthetic credentials.
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const expires = Math.floor(Date.now() / 1000) + 3600;
const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: 'synthetic-user', exp: expires })}.test`;
const storage = new Map([['audit-session', JSON.stringify({
  access_token: token, refresh_token: 'synthetic-refresh', expires_at: expires,
  expires_in: 3600, token_type: 'bearer', user: { id: 'synthetic-user' },
})]]);
const client = createClient('https://security-audit.supabase.co', 'synthetic-key', {
  auth: {
    storageKey: 'audit-session', persistSession: true, autoRefreshToken: false,
    detectSessionInUrl: false,
    storage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  },
  global: { fetch: async () => new Response(JSON.stringify({ message: 'Simulated outage' }), {
    status: 503, headers: { 'Content-Type': 'application/json' },
  }) },
});
const before = await client.auth.getSession();
const legacyLogout = await client.auth.signOut();
assert.ok(legacyLogout.error);
assert.ok((await client.auth.getSession()).data.session);
const result = await client.auth.admin.signOut(token, 'global');
const after = await client.auth.getSession();
assert.ok(before.data.session);
assert.ok(result.error);
assert.ok(after.data.session);
// The application clears its owned storage before requesting remote revocation.
storage.clear();
const cleared = await client.auth.getSession();
assert.equal(cleared.data.session, null);
console.log('Remote revocation failed as expected; clearing owned storage ended the local session.');
await client.auth.stopAutoRefresh();
