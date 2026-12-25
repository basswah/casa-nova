import { supabase } from '@/lib/supabase';
import { withTimeout } from '@/lib/supabase-utils';
import type { AccountReconciliation, AdminUser, AdminUsersPage, CreateUserInput, UpdateUserInput } from '@/types/user-management';
import { z } from 'zod';

const profileSchema = z.object({
  id: z.string(), email: z.string().nullable(), display_name: z.string().nullable(),
  role: z.enum(['admin', 'manager', 'cashier']), is_active: z.boolean(),
  created_at: z.string(), updated_at: z.string(),
});
const usersPageSchema = z.object({
  users: z.array(z.object({
    id: z.string(), email: z.string().nullable(), createdAt: z.string(),
    lastSignIn: z.string().nullable(), profile: profileSchema.nullable(),
  })),
  nextPage: z.number().int().positive().nullable(),
});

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

export class AccountCreationUncertainError extends Error {
  constructor() {
    super('Account creation could not be confirmed');
    this.name = 'AccountCreationUncertainError';
  }
}

async function callAdminApi<T>(action: string, options?: RequestInit): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const controller = new AbortController();
  try {
    let res: Response;
    let json: { error?: string; partial_update?: { auth_updated?: boolean; auth_outcome_unknown?: boolean; profile_updated?: boolean; audit_recorded?: boolean } };
    try {
      res = await withTimeout(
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
      json = await withTimeout(res.json(), ADMIN_API_TIMEOUT_MS, `Admin API ${action} response`);
    } catch (error) {
      if (action === 'create-user') throw new AccountCreationUncertainError();
      throw error;
    }
    if (action === 'create-user' && (res.status >= 500 || (res.ok && (!json || !('id' in json) || typeof json.id !== 'string')))) {
      throw new AccountCreationUncertainError();
    }
    if (!res.ok) {
      const partialUpdate = (json.partial_update?.auth_updated === true
        || json.partial_update?.auth_outcome_unknown === true) && json.partial_update?.profile_updated === false;
      const auditNote = json.partial_update?.audit_recorded === true
        ? ' The failure was recorded for review.'
        : json.partial_update?.audit_recorded === false
          ? ' The failure could not be recorded; contact an administrator.'
          : '';
      throw new AdminApiError(`${json.error || 'Request failed'}${auditNote}`, partialUpdate);
    }
    return json as T;
  } finally {
    controller.abort();
  }
}

export const adminApi = {
  recoverCreateUser: (operationId: string) => callAdminApi<
    { status: 'pending' | 'failed' } | { status: 'complete'; id: string; email: string }
  >('recover-create-user', { method: 'POST', body: JSON.stringify({ operationId }) }),
  listUsers: () => callAdminApi<AdminUser[]>('users'),
  listUsersPage: async (page: number): Promise<AdminUsersPage> =>
    usersPageSchema.parse(await callAdminApi<unknown>('users-page?page=' + page)),
  listReconciliations: () => callAdminApi<AccountReconciliation[]>('reconciliations'),
  resolveReconciliation: (id: string) => callAdminApi<{ resolved: boolean }>('resolve-reconciliation', {
    method: 'POST', body: JSON.stringify({ id }),
  }),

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
