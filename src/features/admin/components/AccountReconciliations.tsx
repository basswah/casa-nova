import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { adminApi } from '@/lib/admin-api';

const reviewKey = ['admin', 'account-reconciliations'] as const;

export function AccountReconciliations() {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const reviews = useQuery({ queryKey: reviewKey, queryFn: adminApi.listReconciliations, retry: false });
  const resolve = useMutation({
    mutationFn: adminApi.resolveReconciliation,
    onSuccess: () => client.invalidateQueries({ queryKey: reviewKey }),
  });

  return (
    <section className="space-y-3 rounded-xl border border-brand-border p-4">
      <h2 className="text-lg font-semibold text-brand-light">{t('users.reconciliationTitle')}</h2>
      <p className="text-sm text-brand-muted">{t('users.reconciliationNotice')}</p>
      {(reviews.isError || resolve.isError) && (
        <div role="alert" className="space-y-2 text-sm text-status-danger">
          <p>{t('users.reconciliationError')}</p>
          <button type="button" className="underline" onClick={() => { resolve.reset(); void reviews.refetch(); }}>{t('common.retry')}</button>
        </div>
      )}
      {!reviews.isLoading && !reviews.isError && reviews.data?.length === 0 && (
        <p className="text-sm text-brand-muted">{t('users.reconciliationEmpty')}</p>
      )}
      {reviews.data?.map((review) => (
        <div key={review.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-brand-border pt-3">
          <div className="min-w-0 text-sm text-brand-light">
            <p>{t(`users.reconciliationStages.${review.failed_stage}`, { defaultValue: review.failed_stage })}</p>
            <p dir="ltr" className="break-all text-brand-muted">{review.target_id}</p>
            <time className="text-brand-muted" dateTime={review.created_at}>
              {new Date(review.created_at).toLocaleString(i18n.language)}
            </time>
          </div>
          <button type="button" disabled={resolve.isPending}
            className="rounded-lg border border-brand-border px-3 py-2 text-sm text-brand-light disabled:opacity-50"
            onClick={() => {
              if (window.confirm(t('users.reconciliationConfirm'))) resolve.mutate(review.id);
            }}>
            {t('users.reconciliationResolve')}
          </button>
        </div>
      ))}
    </section>
  );
}
