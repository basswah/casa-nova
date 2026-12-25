import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettings, useUpdateExchangeRate, useCatalogRepriceImpact } from '@/features/settings/hooks/useSettingsQuery';
import { useToastStore } from '@/features/shared/store/toastSlice';
import { exchangeRateSchema } from '@/features/settings/validations/settingsSchema';
import { QueryErrorState } from '@/features/shared/components/QueryErrorState';
import { Dialog } from '@/features/shared/components/Dialog';
import { SettingsWriteRejected } from '@/features/settings/services/api';

export const ExchangeRateSection = () => {
  const { t } = useTranslation();
  const { data: settings, error: readError, refetch } = useSettings();
  const updateExchangeRate = useUpdateExchangeRate();
  const addToast = useToastStore((s) => s.addToast);
  const [draft, setDraft] = useState<{ value: string; base: number } | null>(null);
  const value = draft?.value ?? settings?.exchangeRate.toString() ?? '';
  const conflict = Boolean(draft && settings && draft.base !== settings.exchangeRate);
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<{ previous: number; next: number } | null>(null);
  const impact = useCatalogRepriceImpact(Boolean(review));

  const handleSave = () => {
    if (saving || uncertain || conflict || !settings || readError) return;
    const parsed = exchangeRateSchema.safeParse(value);
    if (!parsed.success) {
      setError(t('settings.invalidRate', 'Please enter a valid rate'));
      return;
    }
    if (parsed.data === settings.exchangeRate) return;
    setReview({ previous: settings.exchangeRate, next: parsed.data });
  };

  const confirmRate = async () => {
    if (!review || !impact.isSuccess || impact.isFetching || saving || uncertain || !settings || readError) return;
    if (settings.exchangeRate !== review.previous) {
      setReview(null);
      setError(t('settings.rateChanged'));
      return;
    }
    const rate = review.next;
    setReview(null);
    setSaving(true);
    setError(null);
    try {
      const count = await updateExchangeRate.mutateAsync({ rate, expected: review.previous });
      setDraft(null);
      addToast(t('settings.rateUpdatedProducts', { count }), 'success');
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
      <h3 className="text-sm font-semibold text-brand-accent mb-3">{t('settings.exchangeRate')}</h3>
      <p className="text-sm text-brand-muted mb-3">{t('settings.rateDescription')}</p>
      <p className="text-xs text-brand-muted mb-3">{t('settings.rateLimits')}</p>
      {readError && <QueryErrorState onRetry={() => void refetch()} />}
      {conflict && <div role="alert" className="mb-3 text-sm text-status-danger">
        <p>{t('settings.storeConflict')}</p>
        <button type="button" className="underline" onClick={() => { setDraft(null); setError(null); }}>{t('settings.discardDraft')}</button>
      </div>}
      {settings && <p className="text-xs text-brand-muted mb-3">{t('settings.currentRate', { rate: settings.exchangeRate || '—' })}</p>}
      <form noValidate className="flex gap-3 items-end" onSubmit={e => { e.preventDefault(); handleSave(); }}>
        <div className="flex-1">
          <label htmlFor="er-rate" className="sr-only">{t('settings.exchangeRate')}</label>
          <input
            id="er-rate"
            type="number"
            step="any"
            min="0.000001"
            max="1000000000"
            disabled={saving || uncertain || !settings || !!readError}
            value={value}
            onChange={(e) => { if (settings) setDraft({ value: e.target.value, base: draft?.base ?? settings.exchangeRate }); setError(null); }}
            className="w-full px-3 py-2.5 bg-brand-dark border border-brand-border rounded-xl text-sm text-brand-light placeholder-brand-muted focus:outline-none focus:ring-2 focus:ring-brand-accent/25 focus:border-brand-accent/60 hover:border-brand-accent/20 transition-all duration-300 ease-out-expo"
          />
          {error && (
            <p role="alert" className="text-status-danger text-xs mt-1.5">{error}</p>
          )}
        </div>
        <button
          type="submit"
          aria-label={t('settings.saveRate')}
          disabled={saving || uncertain || conflict || !settings || !!readError}
          className="px-5 py-2.5 bg-brand-accent text-brand-on-accent font-semibold rounded-xl hover:bg-[var(--clr-accent-hover)] hover:shadow-[0_0_20px_-4px_rgba(6,61,57,0.25)] transition-all duration-300 ease-out-expo disabled:opacity-40 active:scale-[0.98]"
        >
          {saving ? t('common.saving') : t('common.save')}
        </button>
      </form>
      {uncertain && <button type="button" className="underline mt-3" onClick={() => void checkLatest()}>{t('settings.checkLatest')}</button>}
      {review && <Dialog open label={t('settings.reviewRate')} onClose={() => setReview(null)}>
        <div className="w-full max-w-md rounded-xl border border-brand-border bg-brand-dark p-6 space-y-4">
          <h2 className="text-lg font-semibold">{t('settings.reviewRate')}</h2>
          <p>{t('settings.rateImpact', { previous: review.previous, next: review.next })}</p>
          {impact.isLoading && <p role="status">{t('common.loading')}</p>}
          {impact.isError && <div role="alert"><p>{t('settings.impactUnavailable')}</p><button type="button" className="underline" onClick={() => void impact.refetch()}>{t('common.retry')}</button></div>}
          {impact.isSuccess && <p>{t('settings.impactCount', { count: impact.data })}</p>}
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setReview(null)} className="rounded-lg border border-brand-border px-4 py-2">{t('common.cancel')}</button>
            <button type="button" disabled={!impact.isSuccess || impact.isFetching} onClick={() => void confirmRate()} className="rounded-lg bg-brand-accent text-brand-on-accent px-4 py-2 disabled:opacity-50">{t('common.confirm')}</button>
          </div>
        </div>
      </Dialog>}
    </div>
  );
};
