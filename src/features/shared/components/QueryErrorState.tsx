import { useTranslation } from 'react-i18next';

export const QueryErrorState = ({ onRetry }: { onRetry: () => void }) => {
  const { t } = useTranslation();
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-800/30 bg-status-danger/5 p-4 text-sm text-status-danger">
      <p>{t('common.readFailed')}</p>
      <button type="button" onClick={onRetry} className="rounded-lg border border-current px-3 py-2 font-semibold">
        {t('common.retry')}
      </button>
    </div>
  );
};
