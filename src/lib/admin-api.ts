import { supabase } from '@/lib/supabase';
import { withTimeout } from '@/lib/supabase-utils';
import type { AdminUser, CreateUserInput, UpdateUserInput } from '@/types/user-management';

const functionUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/manage-users`;
const ADMIN_API_TIMEOUT_MS = 15000;

export class AdminApiError extends Error {
  readonly partialUpdate: boolean;

  constructor(message: string, partialUpdate = false) {
    super(message);
    this.name = 'AdminApiError';
    this.partialUpdate = partialUpdate;
  }
}

async function callAdminApi<T>(action: string, options?: RequestInit): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const controller = new AbortController();
  try {
    const res = await withTimeout(
      fetch(`${functionUrl}/${action}`, {
        ...options,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
          ...options?.headers,
        },
      }),
      ADMIN_API_TIMEOUT_MS,
      `Admin API ${action}`,
    );
    const json = await withTimeout(res.json(), ADMIN_API_TIMEOUT_MS, `Admin API ${action} response`);
    if (!res.ok) {
      const partialUpdate = json.partial_update?.auth_updated === true
        && json.partial_update?.profile_updated === false;
      const auditNote = json.partial_update?.audit_recorded === true
        ? ' The failure was recorded for review.'
        : json.partial_update?.audit_recorded === false
          ? ' The failure could not be recorded; contact an administrator.'
          : '';
      throw new AdminApiError(`${json.error || 'Request failed'}${auditNote}`, partialUpdate);
    }
    return json;
  } finally {
    controller.abort();
  }
}

export const adminApi = {
  listUsers: () => callAdminApi<AdminUser[]>('users'),

  createUser: (input: CreateUserInput) =>
    callAdminApi<{ id: string; email: string }>('create-user', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateUser: (input: UpdateUserInput) =>
    callAdminApi<{ success: boolean }>('update-user', {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
};
