import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Product } from '@/types/inventory';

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
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
    <form role="dialog" aria-modal="true" aria-label={t('inventory.adjustStock')}
      className="w-full max-w-md space-y-4 rounded-2xl border border-brand-border bg-brand-dark p-6 text-brand-light"
      onSubmit={async event => {
        event.preventDefault();
        const quantity = Number(delta);
        if (!Number.isSafeInteger(quantity) || quantity === 0 || !reason.trim()) return;
        try { await onSubmit({ productId: product.id, delta: quantity, reason: reason.trim() }); onClose(); }
        catch (err) { setError(err instanceof Error ? err.message : t('common.error')); }
      }}>
      <h2 className="text-lg font-semibold">{t('inventory.adjustStock')} · {product.name}</h2>
      <label className="block">{t('inventory.adjustQuantity')}
        <input required type="number" step="1" value={delta} onChange={event => setDelta(event.target.value)}
          className="mt-1 block w-full rounded-lg border border-brand-border bg-brand-black p-2" />
      </label>
      <label className="block">{t('inventory.adjustReason')}
        <input required value={reason} onChange={event => setReason(event.target.value)}
          className="mt-1 block w-full rounded-lg border border-brand-border bg-brand-black p-2" />
      </label>
      {error && <p role="alert" className="text-red-400">{error}</p>}
      <div className="flex gap-3">
        <button type="submit" disabled={loading} className="rounded-lg bg-brand-gold px-4 py-2 text-brand-black">{t('common.save')}</button>
        <button type="button" disabled={loading} onClick={onClose}>{t('common.cancel')}</button>
      </div>
    </form>
  </div>;
};
