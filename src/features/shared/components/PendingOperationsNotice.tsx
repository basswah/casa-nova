import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { checkPendingOperation, retryPendingOperation } from '@/lib/pending-recovery';
import {
  operationTypes, readPendingOperation, isOperationInFlight, pendingOperationEvent,
  type PendingOperation,
} from '@/lib/pending-operations';
import { useQueryClient } from '@tanstack/react-query';

const readSnapshot = (actorId: string) => {
  try {
    const records = operationTypes.flatMap(type => {
      const record = readPendingOperation(actorId, type);
      return record && !isOperationInFlight(actorId, type) ? [record] : [];
    });
    return { records, storageError: false };
  } catch {
    return { records: [] as PendingOperation[], storageError: true };
  }
};

export const PendingOperationsNotice = ({ actorId }: { actorId: string }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [{ records, storageError }, setSnapshot] = useState(() => readSnapshot(actorId));
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    setSnapshot(readSnapshot(actorId));
  }, [actorId]);

  useEffect(() => {
    let active = true;
    const onChange = (event: Event) => {
      if ((event as CustomEvent<{ actorId: string }>).detail.actorId === actorId) refresh();
    };
    window.addEventListener(pendingOperationEvent, onChange);
    // Check records restored from this tab. Retrying requires an explicit action.
    for (const type of operationTypes) {
      let record: PendingOperation | null;
      try { record = readPendingOperation(actorId, type); } catch { continue; }
      if (!record || isOperationInFlight(actorId, type)) continue;
      void checkPendingOperation(record).then(status => {
        if (!active) return;
        if (status !== 'unknown') {
          setMessage(t(status === 'confirmed' ? 'pendingOperations.confirmed' : 'pendingOperations.rejected'));
          void queryClient.invalidateQueries();
          refresh();
        }
      }).catch(() => { /* Keep the record available for an explicit retry. */ });
    }
    return () => { active = false; window.removeEventListener(pendingOperationEvent, onChange); };
  }, [actorId, refresh, queryClient, t]);

  const handleRetry = async (record: PendingOperation) => {
    if (busy) return;
    setBusy(true);
    try {
      const status = await retryPendingOperation(record);
      setMessage(t(status === 'confirmed' ? 'pendingOperations.confirmed' : 'pendingOperations.rejected'));
      await queryClient.invalidateQueries();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t('common.error'));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  if (!records.length && !message && !storageError) return null;
  return (
    <section aria-label={t('pendingOperations.title')} className="border-b border-amber-700/40 bg-amber-950/30 px-5 py-3 text-sm text-amber-200">
      {storageError && <p role="alert">{t('pendingOperations.storageError')}</p>}
      {message && <p role="status">{message}</p>}
      {records.map(record => (
        <div key={record.id} className="flex flex-wrap items-center justify-between gap-3 py-1">
          <p>{t('pendingOperations.title')} · {t(`pendingOperations.types.${record.type}`)}</p>
          <button type="button" disabled={busy} onClick={() => void handleRetry(record)}
            className="rounded-lg bg-brand-gold px-3 py-2 font-semibold text-brand-black disabled:opacity-50">
            {t('pendingOperations.checkRetry')}
          </button>
        </div>
      ))}
      {message && <button type="button" className="mt-1 underline" onClick={() => setMessage(null)}>{t('common.close')}</button>}
    </section>
  );
};
