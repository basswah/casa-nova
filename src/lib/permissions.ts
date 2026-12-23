import type { UserRole } from '@/types/user-management';

const ALL_ROLES: UserRole[] = ['admin', 'manager', 'cashier'];
const OPERATIONAL_ROLES: UserRole[] = ['admin', 'manager'];
const CASHIER_ROLES: UserRole[] = ['admin', 'manager', 'cashier'];

const ROUTE_ROLES: Record<string, UserRole[]> = {
  '/': OPERATIONAL_ROLES,
  '/inventory': OPERATIONAL_ROLES,
  '/pos': CASHIER_ROLES,
  '/purchases': OPERATIONAL_ROLES,
  '/purchases/suppliers': OPERATIONAL_ROLES,
  '/reports': OPERATIONAL_ROLES,
  '/sales': CASHIER_ROLES,
  '/consignment': OPERATIONAL_ROLES,
  '/returns': CASHIER_ROLES,
  '/admin/users': ['admin'],
  '/settings': OPERATIONAL_ROLES,
  '/profile': ALL_ROLES,
};

export const canAccessRoute = (role: UserRole, path: string): boolean => {
  const normalizedPath = path.startsWith('/purchases/') && path !== '/purchases/suppliers'
    ? '/purchases'
    : path;
  const allowedRoles = ROUTE_ROLES[normalizedPath];
  return allowedRoles?.includes(role) ?? false;
};

export const getRoleHomePath = (role: UserRole): string =>
  role === 'cashier' ? '/pos' : '/';
