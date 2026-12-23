import { lazy, Suspense } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { RootLayout } from '@/layouts/RootLayout';
import { SkeletonCard } from '@/features/shared/components/Skeleton';
import { PageErrorBoundary } from '@/features/shared/components/ErrorBoundary';
import { useProfile } from '@/features/admin/hooks/useUsers';
import { getRoleHomePath } from '@/lib/permissions';
import type { UserRole } from '@/types/user-management';

const LoginPage = lazy(() => import('@/pages/auth/LoginPage').then(m => ({ default: m.LoginPage })));
const DashboardPage = lazy(() => import('@/pages/dashboard/DashboardPage').then(m => ({ default: m.DashboardPage })));
const InventoryPage = lazy(() => import('@/pages/inventory/InventoryPage').then(m => ({ default: m.InventoryPage })));
const PosPage = lazy(() => import('@/pages/pos/PosPage').then(m => ({ default: m.PosPage })));
const SuppliersPage = lazy(() => import('@/pages/purchases/SuppliersPage').then(m => ({ default: m.SuppliersPage })));
const PurchaseOrdersPage = lazy(() => import('@/pages/purchases/PurchaseOrdersPage').then(m => ({ default: m.PurchaseOrdersPage })));
const SettingsPage = lazy(() => import('@/pages/settings/SettingsPage').then(m => ({ default: m.SettingsPage })));
const ReportsPage = lazy(() => import('@/pages/reports/ReportsPage').then(m => ({ default: m.ReportsPage })));
const SalesHistoryPage = lazy(() => import('@/pages/sales/SalesHistoryPage').then(m => ({ default: m.SalesHistoryPage })));
const ReturnsHistoryPage = lazy(() => import('@/pages/sales/ReturnsHistoryPage').then(m => ({ default: m.ReturnsHistoryPage })));
const ConsignmentSalesPage = lazy(() => import('@/pages/consignment/ConsignmentSalesPage').then(m => ({ default: m.ConsignmentSalesPage })));
const UsersPage = lazy(() => import('@/pages/admin/UsersPage').then(m => ({ default: m.UsersPage })));
const ProfilePage = lazy(() => import('@/pages/profile/ProfilePage').then(m => ({ default: m.ProfilePage })));

const PageLoader = () => (
  <div className="max-w-7xl mx-auto space-y-4 p-6">
    <SkeletonCard />
    <SkeletonCard />
  </div>
);

const RoleGate = ({ roles, children }: { roles: UserRole[]; children: React.ReactNode }) => {
  const { profile, loading } = useProfile();
  if (loading) return <PageLoader />;
  if (!profile || !profile.is_active) return <Navigate to="/login" replace />;
  if (!roles.includes(profile.role)) {
    return <Navigate to={getRoleHomePath(profile.role)} replace />;
  }
  return children;
};

const wrapPage = (
  name: string,
  Component: React.LazyExoticComponent<React.FC>,
  allowedRoles?: UserRole[],
) => (
  <PageErrorBoundary pageName={name}>
    <Suspense fallback={<PageLoader />}>
      {allowedRoles ? (
        <RoleGate roles={allowedRoles}>
          <Component />
        </RoleGate>
      ) : <Component />}
    </Suspense>
  </PageErrorBoundary>
);

export const router = createBrowserRouter([
  {
    path: '/login',
    element: wrapPage('login', LoginPage),
  },
  {
    path: '/',
    element: <RootLayout />,
    children: [
      { index: true, element: wrapPage('dashboard', DashboardPage, ['admin', 'manager']) },
      { path: 'inventory', element: wrapPage('inventory', InventoryPage, ['admin', 'manager']) },
      { path: 'pos', element: wrapPage('pos', PosPage, ['admin', 'manager', 'cashier']) },
      { path: 'purchases/suppliers', element: wrapPage('suppliers', SuppliersPage, ['admin', 'manager']) },
      { path: 'purchases', element: wrapPage('purchases', PurchaseOrdersPage, ['admin', 'manager']) },
      { path: 'purchases/:id', element: wrapPage('purchase-detail', PurchaseOrdersPage, ['admin', 'manager']) },
      { path: 'settings', element: wrapPage('settings', SettingsPage, ['admin', 'manager']) },
      { path: 'reports', element: wrapPage('reports', ReportsPage, ['admin', 'manager']) },
      { path: 'sales', element: wrapPage('sales', SalesHistoryPage, ['admin', 'manager', 'cashier']) },
      { path: 'consignment', element: wrapPage('consignment', ConsignmentSalesPage, ['admin', 'manager']) },
      { path: 'returns', element: wrapPage('returns', ReturnsHistoryPage, ['admin', 'manager', 'cashier']) },
      { path: 'admin/users', element: wrapPage('users', UsersPage, ['admin']) },
      { path: 'profile', element: wrapPage('profile', ProfilePage, ['admin', 'manager', 'cashier']) },
    ],
  },
]);
