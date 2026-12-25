import { useTranslation } from 'react-i18next';
import type { AdminUser } from '@/types/user-management';

interface UsersTableProps {
  users: AdminUser[];
  loading: boolean;
  error: string | null;
  onEdit: (user: AdminUser) => void;
  onRefresh: () => void;
}

export const UsersTable = ({ users, loading, error, onEdit, onRefresh }: UsersTableProps) => {
  const { t } = useTranslation();

  if (loading) {
    return (
      <div className="animate-pulse space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-14 bg-brand-surface-hover rounded-xl" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center py-12">
        <p role="alert" className="text-status-danger mb-4">{t(error)}</p>
        <button onClick={onRefresh} className="px-4 py-2 bg-brand-dark border border-brand-border rounded-xl text-sm text-brand-accent hover:bg-brand-surface-hover transition-all duration-200">{t('common.retry')}</button>
      </div>
    );
  }

  if (users.length === 0) {
    return <p className="text-brand-muted text-center py-12">{t('users.noUsers')}</p>;
  }

  return (
    <div className="rounded-xl border border-brand-border">
      <div className="space-y-3 p-3 md:hidden">
        {users.map(user => <article key={user.id} className="space-y-2 rounded-xl border border-brand-border p-3">
          <p className="break-words font-semibold text-brand-light">{user.profile?.display_name || '—'}</p>
          <p dir="ltr" className="break-all text-sm text-brand-muted">{user.email || '—'}</p>
          <p className="text-sm text-brand-muted">{user.profile ? t(`users.roles.${user.profile.role}`) : t('common.unknown')} · {user.profile ? t(user.profile.is_active ? 'users.active' : 'users.inactive') : t('users.missingProfile')}</p>
          <button type="button" disabled={!user.profile} onClick={() => onEdit(user)}
            className="rounded-lg border border-brand-border px-4 py-2 text-sm text-brand-accent disabled:opacity-50">{t('common.edit')}</button>
        </article>)}
      </div>
      <div className="hidden overflow-x-auto md:block">
      <table className="min-w-full divide-y divide-brand-border">
        <thead className="bg-brand-black">
          <tr>
            <th className="px-4 py-3 text-start text-xs font-medium text-brand-muted uppercase tracking-wider">{t('users.displayName')}</th>
            <th className="px-4 py-3 text-start text-xs font-medium text-brand-muted uppercase tracking-wider">{t('users.email')}</th>
            <th className="px-4 py-3 text-start text-xs font-medium text-brand-muted uppercase tracking-wider">{t('users.role')}</th>
            <th className="px-4 py-3 text-start text-xs font-medium text-brand-muted uppercase tracking-wider">{t('common.status')}</th>
            <th className="px-4 py-3 text-start text-xs font-medium text-brand-muted uppercase tracking-wider">{t('common.actions')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-brand-border bg-brand-dark">
          {users.map((user) => (
            <tr key={user.id} className="hover:bg-brand-surface-hover transition-colors">
              <td className="px-4 py-3 text-sm text-brand-light font-medium [overflow-wrap:anywhere]">
                {user.profile?.display_name || '-'}
              </td>
              <td dir="ltr" className="px-4 py-3 text-sm text-brand-muted font-mono [overflow-wrap:anywhere]">{user.email || '-'}</td>
              <td className="px-4 py-3">
                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                  user.profile?.role === 'admin' ? 'bg-brand-accent/20 text-brand-accent' :
                  user.profile?.role === 'manager' ? 'bg-status-info/10 text-status-info' :
                  'bg-brand-surface-hover text-brand-muted'
                }`}>
                  {user.profile ? t(`users.roles.${user.profile.role}`) : t('common.unknown')}
                </span>
              </td>
              <td className="px-4 py-3">
                {user.profile ? (
                  <span className={`inline-flex items-center gap-1.5 text-sm ${user.profile.is_active ? 'text-status-success' : 'text-status-danger'}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${user.profile.is_active ? 'bg-green-400' : 'bg-red-400'}`} />
                    {user.profile.is_active ? t('users.active') : t('users.inactive')}
                  </span>
                ) : <span className="text-sm text-status-danger">{t('users.missingProfile')}</span>}
              </td>
              <td className="px-4 py-3">
                <button
                  onClick={() => onEdit(user)}
                  disabled={!user.profile}
                  className="text-xs text-brand-muted hover:text-brand-accent transition-colors"
                >
                  {t('common.edit')}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
};
