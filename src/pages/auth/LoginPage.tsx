import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/store/rootStore';
import BrandMark from '@/features/shared/components/BrandMark';
import { ThemeSwitcher } from '@/features/shared/components/ThemeSwitcher';
import { LanguageSwitcher } from '@/features/shared/components/LanguageSwitcher';
import { useProfile } from '@/features/admin/hooks/useUsers';
import { getRoleHomePath } from '@/lib/permissions';

export const LoginPage = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const signIn = useAppStore((s) => s.signIn);
  const loading = useAppStore((s) => s.loading);
  const signingOut = useAppStore(s => s.signingOut);
  const signOutNotice = useAppStore(s => s.signOutNotice);
  const user = useAppStore((s) => s.user);
  const { profile, loading: profileLoading, error: profileError, refresh } = useProfile();
  const accountError = user && !loading && !profileLoading
    ? profileError ? t('auth.profileError')
      : !profile ? t('auth.profileMissing')
        : !profile.is_active ? t('auth.accountInactive') : null
    : null;

  useEffect(() => { document.title = `${t('nav.title')} — ${t('auth.login')}`; }, [t]);
  useEffect(() => {
    if (!loading && profile?.is_active) {
      navigate(getRoleHomePath(profile.role), { replace: true });
    }
  }, [loading, profile, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    try {
      await signIn(email, password);
    } catch (err) {
      setError(err instanceof Error && /invalid login credentials/i.test(err.message)
        ? 'auth.invalidCredentials' : 'auth.loginError');
    }
  };

  return (
    <div className="min-h-dvh bg-brand-black flex items-center justify-center p-4 sm:p-8" dir={i18n.dir()}>
      <div className="w-full max-w-3xl overflow-hidden rounded-2xl border border-brand-border bg-brand-dark shadow-[var(--shadow-floating)] grid md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="relative bg-brand-petrol text-brand-ivory flex flex-col items-center justify-center min-h-48 md:min-h-[450px] p-8 overflow-hidden">
          <div className="absolute inset-x-0 bottom-0 h-20 brand-roof-pattern opacity-30" aria-hidden="true" />
          <BrandMark label={t('nav.title')} />
        </div>
        <form onSubmit={handleSubmit} className="p-6 sm:p-9 self-center">
          <div className="flex justify-end gap-2 mb-7"><ThemeSwitcher label={t("common.appearance")} /><LanguageSwitcher /></div>
          <h1 className="text-2xl font-bold text-brand-light mb-6">{t('nav.title')}</h1>
          {signingOut && <p role="status" className="mb-4 text-sm text-brand-muted">{t('auth.signingOut')}</p>}
          {signOutNotice && <p role="alert" className="mb-4 text-sm text-status-warning">{t('auth.remoteSignOutFailed')}</p>}
        
          {(error || accountError) && (
            <div role="alert" className="p-3 mb-4 bg-status-danger/10 border border-red-800/50 rounded-lg text-status-danger text-sm">
              {error ? t(error) : accountError}
              {accountError && profileError && (
                <button type="button" onClick={() => void refresh()} className="block mt-2 underline">
                  {t('common.retry')}
                </button>
              )}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-medium text-brand-muted mb-1.5">{t('auth.email')}</label>
              <input
                id="email"
                type="email"
                name="email"
                autoComplete="username"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
                className="w-full px-3 py-2.5 bg-brand-black border border-brand-border rounded-lg text-brand-light focus:outline-none focus:ring-2 focus:ring-brand-accent/40 focus:border-brand-accent transition-all duration-200"
                placeholder={t('auth.emailPlaceholder')}
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-medium text-brand-muted mb-1.5">{t('auth.password')}</label>
              <input
                id="password"
                type="password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full px-3 py-2.5 bg-brand-black border border-brand-border rounded-lg text-brand-light focus:outline-none focus:ring-2 focus:ring-brand-accent/40 focus:border-brand-accent transition-all duration-200"
                placeholder={t('auth.passwordPlaceholder')}
              />
            </div>

            <button
              type="submit"
              disabled={loading || signingOut}
              className="w-full py-2.5 bg-brand-accent text-brand-on-accent font-semibold rounded-lg hover:bg-[var(--clr-accent-hover)] transition-all duration-200 disabled:opacity-40 active:scale-[0.98]"
            >
              {loading ? t('auth.redirecting') : t('auth.login')}
            </button>
          </div>

          <p className="text-xs text-brand-muted text-center mt-4">{t('auth.hint')}</p>
        </form>
      </div>
    </div>
  );
};
