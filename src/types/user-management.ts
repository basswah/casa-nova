export type UserRole = 'admin' | 'cashier' | 'manager';

export interface Profile {
  id: string;
  email: string | null;
  display_name: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminUser {
  id: string;
  email: string | null;
  createdAt: string;
  lastSignIn: string | null;
  profile: Profile | null;
}

export interface AdminUsersPage {
  users: AdminUser[];
  nextPage: number | null;
}

export interface CreateUserInput {
  operationId?: string;
  email: string;
  password: string;
  displayName: string;
  role: UserRole;
}

export interface UpdateUserInput {
  id: string;
  email?: string;
  password?: string;
  displayName?: string;
  role?: UserRole;
  isActive?: boolean;
}

export interface AccountReconciliation {
  id: string;
  actor_id: string;
  target_id: string;
  auth_fields: string[];
  profile_fields: string[];
  failed_stage: string;
  failure_code: string;
  created_at: string;
}
