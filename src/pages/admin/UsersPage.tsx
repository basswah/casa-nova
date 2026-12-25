import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { UsersTable } from '@/features/admin/components/UsersTable';
import { UserFormModal } from '@/features/admin/components/UserFormModal';
import { AccountReconciliations } from '@/features/admin/components/AccountReconciliations';
import { useUsers } from '@/features/admin/hooks/useUsers';
import type { AdminUser } from '@/types/user-management';

export const UsersPage = () => {
  const { t } = useTranslation();
  const { users, loading, error, refresh, hasNextPage, loadingMore, loadMoreError, loadMore } = useUsers();
  const [editUser, setEditUser] = useState<AdminUser | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  useEffect(() => { document.title = `${t('nav.title')} — ${t('users.title')}`; }, [t]);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-brand-accent tracking-tight">{t('users.title')}</h1>
        <button
          onClick={() => setShowAdd(true)}
          className="px-4 py-2 text-sm font-semibold text-brand-on-accent bg-brand-accent rounded-lg hover:bg-[var(--clr-accent-hover)] transition-all active:scale-[0.98]"
        >
          {t('users.addUser')}
        </button>
      </div>

      <p className="text-sm text-brand-muted">{t('users.managementNotice')}</p>

      <UsersTable users={users} loading={loading} error={error} onEdit={setEditUser} onRefresh={refresh} />
      {loadMoreError && <p role="alert" className="text-sm text-status-danger">{t('users.loadError')}</p>}
      {hasNextPage && <button type="button" disabled={loadingMore} onClick={() => void loadMore()}
        className="rounded-lg border border-brand-border px-4 py-2 text-sm text-brand-light disabled:opacity-50">
        {loadingMore ? t('common.loading') : t('users.loadMore')}
      </button>}
      <AccountReconciliations />

      {(showAdd || editUser) && (
        <UserFormModal
          editUser={showAdd ? null : editUser}
          onClose={() => { setShowAdd(false); setEditUser(null); }}
          onSaved={() => { setShowAdd(false); setEditUser(null); refresh(); }}
        />
      )}
    </div>
  );
};
