import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { checkPendingOperation, retryPendingOperation } from '@/lib/pending-recovery';
import {
  operationTypes, readPendingOperation, isOperationInFlight, pendingOperationEvent,
  type PendingOperation,
} from '@/lib/pending-operations';
import { useQueryClient } from '@tanstack/react-query';

const readSnapshot = async (actorId: string) => {
  try {
    const entries = await Promise.all(operationTypes.map(async type => {
      const record = await readPendingOperation(actorId, type);
      return record && !isOperationInFlight(actorId, type) ? [record] : [];
    }));
    const records = entries.flat();
    return { records, storageError: false };
  } catch {
    return { records: [] as PendingOperation[], storageError: true };
  }
};

export const PendingOperationsNotice = ({ actorId }: { actorId: string }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [{ records, storageError }, setSnapshot] = useState<{ records: PendingOperation[]; storageError: boolean }>(
    { records: [], storageError: false },
  );
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    void readSnapshot(actorId).then(setSnapshot);
  }, [actorId]);

  useEffect(() => {
    let active = true;
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ actorId: string; remote?: boolean; outcome?: 'success' | 'rejected' }>).detail;
      if (detail.actorId !== actorId) return;
      refresh();
      if (detail.remote && detail.outcome) {
        setMessage(t(detail.outcome === 'success' ? 'pendingOperations.confirmed' : 'pendingOperations.rejected'));
        void queryClient.invalidateQueries();
      }
    };
    window.addEventListener(pendingOperationEvent, onChange);
    // Check restored records. Retrying requires an explicit action.
    void readSnapshot(actorId).then(snapshot => {
      if (!active) return;
      setSnapshot(snapshot);
      for (const record of snapshot.records) {
        void checkPendingOperation(record).then(status => {
        if (!active) return;
        if (status !== 'unknown') {
          setMessage(t(status === 'confirmed' ? 'pendingOperations.confirmed' : 'pendingOperations.rejected'));
          void queryClient.invalidateQueries();
          refresh();
        }
        }).catch(() => { /* Keep the record available for an explicit retry. */ });
      }
    });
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
    <section aria-label={t('pendingOperations.title')} className="border-b border-amber-700/40 bg-status-warning/10 px-5 py-3 text-sm text-status-warning">
      {storageError && <p role="alert">{t('pendingOperations.storageError')}</p>}
      {message && <p role="status">{message}</p>}
      {records.map(record => (
        <div key={record.id} className="flex flex-wrap items-center justify-between gap-3 py-1">
          <p>{t('pendingOperations.title')} · {t(`pendingOperations.types.${record.type}`)}</p>
          <button type="button" disabled={busy} onClick={() => void handleRetry(record)}
            className="rounded-lg bg-brand-accent px-3 py-2 font-semibold text-brand-on-accent disabled:opacity-50">
            {t('pendingOperations.checkRetry')}
          </button>
        </div>
      ))}
      {message && <button type="button" className="mt-1 underline" onClick={() => setMessage(null)}>{t('common.close')}</button>}
    </section>
  );
};
