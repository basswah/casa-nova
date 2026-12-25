import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettings, useUpdateStoreInfo } from '@/features/settings/hooks/useSettingsQuery';
import { QueryErrorState } from '@/features/shared/components/QueryErrorState';
import { useToastStore } from '@/features/shared/store/toastSlice';
import { SettingsWriteRejected } from '@/features/settings/services/api';
import { storeInfoSchema, STORE_NAME_MAX, STORE_ADDRESS_MAX } from '@/features/settings/validations/settingsSchema';

export const StoreInfoSection = () => {
  const { t } = useTranslation();
  const { data: settings, error: readError, refetch } = useSettings();
  const updateStoreInfo = useUpdateStoreInfo();
  const addToast = useToastStore((s) => s.addToast);
  const [draft, setDraft] = useState<{ name: string; address: string; baseName: string; baseAddress: string } | null>(null);
  const name = draft?.name ?? settings?.storeName ?? '';
  const address = draft?.address ?? settings?.storeAddress ?? '';
  const conflict = Boolean(draft && settings && (draft.baseName !== settings.storeName || draft.baseAddress !== settings.storeAddress));
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changeDraft = (field: 'name' | 'address', value: string) => {
    if (!settings) return;
    setDraft({ name, address, baseName: settings.storeName, baseAddress: settings.storeAddress, ...draft, [field]: value });
    setError(null);
  };

  const handleSave = async () => {
    if (!settings || readError || conflict || saving || uncertain) return;
    if (!storeInfoSchema.safeParse({ name, address }).success) {
      setError(t('settings.invalidStoreInfo'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateStoreInfo.mutateAsync({ name: name.trim(), address: address.trim(), expectedName: settings.storeName, expectedAddress: settings.storeAddress });
      setDraft(null);
      addToast(t('settings.storeInfoUpdated', 'Store info updated successfully'), 'success');
    } catch (err) {
      if (!(err instanceof SettingsWriteRejected)) {
        setUncertain(true);
        setError(t('settings.writeUncertain'));
        return;
      }
      const msg = t(err instanceof Error && err.message === 'Settings changed elsewhere' ? 'settings.storeConflict' : 'settings.writeRejected');
      setError(msg);
      addToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const checkLatest = async () => {
    const result = await refetch();
    if (result.isSuccess) { setDraft(null); setUncertain(false); setError(null); }
  };

  return (
    <div className="bg-brand-dark rounded-xl p-5 border border-brand-border">
      <h3 className="text-sm font-semibold text-brand-accent mb-4">{t('settings.storeInfo')}</h3>
      {readError && <QueryErrorState onRetry={() => void refetch()} />}
      {conflict && <div role="alert" className="mb-3 text-sm text-status-danger">
        <p>{t('settings.storeConflict')}</p>
        <button type="button" className="underline" onClick={() => { setDraft(null); setError(null); }}>{t('settings.discardDraft')}</button>
      </div>}
      <form noValidate onSubmit={e => { e.preventDefault(); void handleSave(); }}>
      <div className="space-y-3 mb-4">
        <div>
          <label htmlFor="si-name" className="block text-xs text-brand-muted mb-1.5 tracking-wide">{t('settings.storeName')}</label>
          <input
            id="si-name"
            type="text"
            required
            maxLength={STORE_NAME_MAX}
            aria-describedby="si-name-limit"
            value={name}
            disabled={!settings || !!readError || saving || uncertain}
            onChange={(e) => changeDraft('name', e.target.value)}
            className="w-full px-3 py-2.5 bg-brand-dark border border-brand-border rounded-xl text-sm text-brand-light placeholder-brand-muted focus:outline-none focus:ring-2 focus:ring-brand-accent/25 focus:border-brand-accent/60 hover:border-brand-accent/20 transition-all duration-300 ease-out-expo"
          />
          <p id="si-name-limit" className="mt-1 text-xs text-brand-muted">{t('settings.characterLimit', { count: STORE_NAME_MAX })}</p>
        </div>
        <div>
          <label htmlFor="si-address" className="block text-xs text-brand-muted mb-1.5 tracking-wide">{t('settings.storeAddress')}</label>
          <textarea
            id="si-address"
            rows={2}
            required
            maxLength={STORE_ADDRESS_MAX}
            aria-describedby="si-address-limit"
            value={address}
            disabled={!settings || !!readError || saving || uncertain}
            onChange={(e) => changeDraft('address', e.target.value)}
            className="w-full px-3 py-2.5 bg-brand-dark border border-brand-border rounded-xl text-sm text-brand-light placeholder-brand-muted focus:outline-none focus:ring-2 focus:ring-brand-accent/25 focus:border-brand-accent/60 hover:border-brand-accent/20 transition-all duration-300 ease-out-expo resize-none"
          />
          <p id="si-address-limit" className="mt-1 text-xs text-brand-muted">{t('settings.characterLimit', { count: STORE_ADDRESS_MAX })}</p>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-status-danger text-xs mb-3">{error}</p>
      )}
      {uncertain && <button type="button" className="underline mb-3" onClick={() => void checkLatest()}>{t('settings.checkLatest')}</button>}
      <button
        type="submit"
        aria-label={t('settings.saveStoreInfo')}
        disabled={saving || !settings || !!readError || conflict || uncertain}
        className="px-5 py-2.5 bg-brand-accent text-brand-on-accent font-semibold rounded-xl hover:bg-[var(--clr-accent-hover)] hover:shadow-[0_0_20px_-4px_rgba(6,61,57,0.25)] transition-all duration-300 ease-out-expo disabled:opacity-40 active:scale-[0.98]"
      >
        {saving ? t('common.saving') : t('common.save')}
      </button>
      </form>
    </div>
  );
};
