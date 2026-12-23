import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ExchangeRateSection } from '@/features/settings/components/ExchangeRateSection';
import { StoreInfoSection } from '@/features/settings/components/StoreInfoSection';
import { useProfile } from '@/features/admin/hooks/useUsers';

export const SettingsPage = () => {
  const { t } = useTranslation();
  const { profile } = useProfile();
  useEffect(() => { document.title = `${t('nav.title')} — ${t('settings.title')}`; }, [t]);
  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-brand-accent tracking-tight">{t('settings.title')}</h1>
      <ExchangeRateSection />
      {profile?.role === 'admin' && <StoreInfoSection />}
    </div>
  );
};
