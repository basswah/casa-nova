import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Product } from '@/types/inventory';
import { Dialog } from '@/features/shared/components/Dialog';
import { OperationRejected } from '@/lib/pending-operations';

export const StockAdjustmentForm = ({ product, onClose, onSubmit, loading }: {
  product: Product;
  onClose: () => void;
  onSubmit: (input: { productId: string; delta: number; reason: string }) => Promise<void>;
  loading: boolean;
}) => {
  const { t } = useTranslation();
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  return <Dialog open label={t('inventory.adjustStock')} onClose={onClose} dismissible={!loading}>
    <form
      noValidate
      className="w-full max-w-md space-y-4 rounded-2xl border border-brand-border bg-brand-dark p-6 text-brand-light"
      onSubmit={async event => {
        event.preventDefault();
        const quantity = Number(delta);
        if (loading) return;
        setError('');
        if (!Number.isSafeInteger(quantity) || quantity === 0) {
          setError(t('inventory.adjustInvalidQuantity'));
          return;
        }
        if (!reason.trim()) {
          setError(t('inventory.adjustReasonRequired'));
          return;
        }
        try { await onSubmit({ productId: product.id, delta: quantity, reason: reason.trim() }); onClose(); }
        catch (err) { setError(t(err instanceof OperationRejected ? 'inventory.adjustRejected' : 'inventory.adjustUnconfirmed')); }
      }}>
      <h2 className="text-lg font-semibold">{t('inventory.adjustStock')} · {product.name}</h2>
      <label className="block">{t('inventory.adjustQuantity')}
        <input required type="number" step="1" value={delta} disabled={loading} onChange={event => { setDelta(event.target.value); setError(''); }}
          className="mt-1 block w-full rounded-lg border border-brand-border bg-brand-black p-2" />
      </label>
      <label className="block">{t('inventory.adjustReason')}
        <input required value={reason} disabled={loading} onChange={event => { setReason(event.target.value); setError(''); }}
          className="mt-1 block w-full rounded-lg border border-brand-border bg-brand-black p-2" />
      </label>
      {error && <p role="alert" className="text-status-danger">{error}</p>}
      <div className="flex gap-3">
        <button type="submit" disabled={loading} className="rounded-lg bg-brand-accent px-4 py-2 text-brand-on-accent">{t('common.save')}</button>
        <button type="button" disabled={loading} onClick={onClose}>{t('common.cancel')}</button>
      </div>
    </form>
  </Dialog>;
};
