import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '@/features/shared/components/Dialog';
import { useProducts } from '@/features/inventory/hooks/useProducts';
import { usePurchaseOrders } from '../hooks/usePurchaseOrders';
import { usePurchaseOrderItems } from '../hooks/usePurchaseOrderItems';
import { useCreatePurchaseReturn } from '../hooks/usePurchaseReturns';
import { useToastStore } from '@/features/shared/store/toastSlice';
import { useAuth } from '@/features/auth/hooks/useAuth';

const inputClass = 'w-full px-3 py-2.5 bg-brand-dark border border-brand-border rounded-xl text-sm text-brand-light focus:outline-none focus:ring-2 focus:ring-brand-accent/25';
export const PurchaseReturnForm = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const { t } = useTranslation();
  const addToast = useToastStore(s => s.addToast);
  const { user } = useAuth();
  const orders = usePurchaseOrders();
  const { data: products = [] } = useProducts();
  const [poId, setPoId] = useState('');
  const [lineId, setLineId] = useState('');
  const lines = usePurchaseOrderItems(poId || null);
  const createReturn = useCreatePurchaseReturn();
  const [quantity, setQuantity] = useState('1');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const line = lines.data?.find(item => item.id === lineId);
  const qty = Number(quantity);
  const valid = !!line?.product_id && Number.isInteger(qty) && qty > 0 && qty <= line.quantity;
  const close = () => {
    setPoId(''); setLineId(''); setQuantity('1'); setReason(''); setError(''); onClose();
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid || !line?.product_id || loading) return;
    setLoading(true); setError('');
    try {
      await createReturn.mutateAsync({
        po_id: poId, purchase_order_item_id: line.id, product_id: line.product_id, quantity: qty,
        unit_price_usd: line.unit_price_usd, unit_price_syp: line.unit_price_syp,
        reason: reason.trim() || null, created_by: user?.id ?? null,
      });
      addToast(t('returns.created', 'Return recorded successfully'), 'success');
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.error'));
    } finally { setLoading(false); }
  };
  return <Dialog open={open} label={t('returns.addReturn', 'Record Purchase Return')} onClose={close} dismissible={!loading}>
    <div className="bg-brand-dark rounded-3xl p-6 w-full max-w-lg mx-auto max-h-[90dvh] overflow-y-auto border border-brand-border">
      <h2 className="mb-6 text-xl font-bold text-brand-accent">{t('returns.addReturn', 'Record Purchase Return')}</h2>
      <form onSubmit={submit} className="space-y-5">
        <label className="block">{t('returns.purchaseInvoice', 'Purchase invoice')}
          <select className={inputClass} required value={poId} disabled={loading || orders.isLoading || orders.isError}
            onChange={e => { setPoId(e.target.value); setLineId(''); setQuantity('1'); setError(''); }}>
            <option value="">{t('returns.selectInvoice', 'Select received invoice')}</option>
            {orders.data?.filter(o => o.status === 'received').map(o =>
              <option key={o.id} value={o.id}>{o.order_date} · {o.supplier?.name ?? ''} · {o.id}</option>)}
          </select>
        </label>
        {orders.isError && <button type="button" onClick={() => void orders.refetch()}>{t('common.retry')}</button>}
        <label className="block">{t('returns.invoiceLine', 'Invoice line')}
          <select className={inputClass} required value={lineId} disabled={!poId || lines.isLoading || lines.isError || loading}
            onChange={e => { setLineId(e.target.value); setQuantity('1'); }}>
            <option value="">{t('returns.selectInvoiceLine', 'Select invoice line')}</option>
            {lines.data?.filter(i => i.product_id).map(i => <option key={i.id} value={i.id}>
              {products.find(p => p.id === i.product_id)?.name ?? i.product_id} · {i.quantity} · ${i.unit_price_usd}
            </option>)}
          </select>
        </label>
        {lines.isError && <button type="button" onClick={() => void lines.refetch()}>{t('common.retry')}</button>}
        <label className="block">{t('common.quantity')}
          <input className={inputClass} type="number" min="1" max={line?.quantity} step="1" required
            disabled={!line || loading} value={quantity} onChange={e => setQuantity(e.target.value)} />
        </label>
        {line && <div className="rounded-xl border border-brand-border p-4">
          <div>{t('returns.totalRefund', 'Total Refund')}</div>
          <div className="font-mono">${(valid ? qty * line.unit_price_usd : 0).toFixed(2)} · {(valid ? qty * line.unit_price_syp : 0).toLocaleString()} SYP</div>
        </div>}
        <label className="block">{t('returns.reason', 'Reason')}
          <textarea className={inputClass} value={reason} disabled={loading} onChange={e => setReason(e.target.value)} />
        </label>
        {error && <p role="alert" className="text-status-danger">{error}</p>}
        <div className="flex gap-3">
          <button type="button" disabled={loading} onClick={close}>{t('common.cancel')}</button>
          <button type="submit" disabled={!valid || loading} className="flex-1 py-3 bg-brand-accent text-brand-on-accent rounded-xl disabled:opacity-40">
            {loading ? t('common.saving') : t('returns.submitReturn', 'Record Return')}
          </button>
        </div>
      </form>
    </div>
  </Dialog>;
};
