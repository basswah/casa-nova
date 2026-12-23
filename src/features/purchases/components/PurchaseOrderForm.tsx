import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Plus, WarningCircle } from '@phosphor-icons/react';
import { useSuppliers } from '@/features/purchases/hooks/useSuppliers';
import { useProducts } from '@/features/inventory/hooks/useProducts';
import { useSettings } from '@/features/settings/hooks/useSettingsQuery';
import { POFormHeader } from '@/features/purchases/components/purchase-orders/POFormHeader';
import { POItemRow } from '@/features/purchases/components/purchase-orders/POItemRow';
import { NewProductModal } from '@/features/purchases/components/purchase-orders/NewProductModal';
import { pricePurchaseLine, roundMoney } from '@/lib/pricing';
import { formatStoreDate } from '@/lib/store-day';
import { Dialog } from '@/features/shared/components/Dialog';
import { pendingOperationEvent, readPendingOperation } from '@/lib/pending-operations';
import { getOperationActor } from '@/lib/operation-actor';

interface ItemRow {
  _key: number;
  product_id: string;
  product_name: string;
  quantity: string;
  unit_price_usd: string;
}

interface PurchaseOrderFormProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (order: { supplier_id: string; order_date: string; total_usd: number; total_syp: number; status: string }, items: { product_id: string | null; product_name: string; quantity: number; unit_price_usd: number; unit_price_syp: number }[]) => Promise<void>;
}

let nextKey = 1;
const createItem = (): ItemRow => ({ _key: nextKey++, product_id: '', product_name: '', quantity: '', unit_price_usd: '' });

export const PurchaseOrderForm = ({ open, onClose, onSubmit }: PurchaseOrderFormProps) => {
  const { t } = useTranslation();
  const { data: suppliers = [] } = useSuppliers();
  const { data: products = [] } = useProducts();
  const { data: settings } = useSettings();
  const exchangeRate = settings?.exchangeRate ?? 0;

  const [formData, setFormData] = useState({
    supplier_id: '',
    items: [createItem()],
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showNewProduct, setShowNewProduct] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<Parameters<PurchaseOrderFormProps['onSubmit']> | null>(null);
  useEffect(() => {
    const onResolved = (event: Event) => {
      const detail = (event as CustomEvent<{ actorId: string; type: string; outcome?: string }>).detail;
      if (detail.actorId !== getOperationActor() || detail.type !== 'purchase_invoice' || !detail.outcome) return;
      if (unconfirmed && detail.outcome === 'success') {
        setFormData({ supplier_id: '', items: [createItem()] });
        setError(null);
      }
      setUnconfirmed(null);
    };
    window.addEventListener(pendingOperationEvent, onResolved);
    return () => window.removeEventListener(pendingOperationEvent, onResolved);
  }, [unconfirmed]);
  const pricedRows = formData.items.map(item => pricePurchaseLine(
    item.quantity.trim() ? Number(item.quantity) : 0,
    item.unit_price_usd.trim() ? Number(item.unit_price_usd) : NaN,
    exchangeRate,
  ));
  const totalUsd = roundMoney(pricedRows.reduce((sum, row) => sum + (row?.line_total_usd ?? 0), 0));
  const totalSyp = roundMoney(pricedRows.reduce((sum, row) => sum + (row?.line_total_syp ?? 0), 0));

  const handleSupplierChange = (supplier_id: string) => {
    setFormData(prev => ({ ...prev, supplier_id }));
  };

  const handleAddItem = () => {
    setFormData(prev => ({
      ...prev,
      items: [...prev.items, createItem()],
    }));
  };

  const handleRemoveItem = (key: number) => {
    if (formData.items.length > 1) {
      setFormData(prev => ({
        ...prev,
        items: prev.items.filter((i) => i._key !== key),
      }));
    }
  };

  const handleItemChange = (index: number, field: keyof ItemRow, value: string) => {
    setFormData(prev => {
      const newItems = [...prev.items];
      newItems[index] = { ...newItems[index], [field]: value };
      return { ...prev, items: newItems };
    });
  };

  const handleNewProductCreated = (product: { id: string; name: string }) => {
    setFormData(prev => {
      const emptyIndex = prev.items.findIndex(i => !i.product_id && !i.product_name);
      if (emptyIndex >= 0) {
        const newItems = [...prev.items];
        newItems[emptyIndex] = { ...newItems[emptyIndex], product_id: product.id, product_name: product.name };
        return { ...prev, items: newItems };
      }
      return { ...prev, items: [...prev.items, { ...createItem(), product_id: product.id, product_name: product.name }] };
    });
    setShowNewProduct(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    let submitted: Parameters<PurchaseOrderFormProps['onSubmit']> | null = unconfirmed;
    try {
      if (!submitted) {
      if (!formData.supplier_id) {
        throw new Error(t('purchases.selectSupplier', 'Please select a supplier'));
      }
      if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
        throw new Error(t('settings.invalidRate', 'Please enter a valid rate'));
      }
      if (formData.items.some((item, index) => !item.product_name.trim() || !pricedRows[index])) {
        throw new Error(t('purchases.addAtLeastOne', 'Please add at least one valid item'));
      }
      const items = formData.items.map((item, index) => {
        const price = pricedRows[index]!;
        return {
          product_id: item.product_id || null,
          product_name: item.product_name,
          quantity: price.quantity,
          unit_price_usd: price.unit_price_usd,
          unit_price_syp: price.unit_price_syp,
        };
      });

      submitted = [
        {
          supplier_id: formData.supplier_id,
          order_date: formatStoreDate(),
          total_usd: totalUsd,
          total_syp: totalSyp,
          status: 'received',
        },
        items,
      ];
      }
      await onSubmit(...submitted);
      setUnconfirmed(null);
      setFormData({ supplier_id: '', items: [createItem()] });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.error'));
      const actor = getOperationActor();
      if (actor && submitted) {
        try {
          const record = await readPendingOperation(actor, 'purchase_invoice');
          const payload = record?.payload as { order?: unknown; items?: unknown } | undefined;
          if (payload && JSON.stringify(payload.order) === JSON.stringify(submitted[0]) &&
            JSON.stringify(payload.items) === JSON.stringify(submitted[1])) setUnconfirmed(submitted);
          else setUnconfirmed(null);
        } catch { /* The global recovery notice reports storage failures. */ }
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <Dialog open label={t('purchases.addInvoice')} onClose={onClose} dismissible={!loading}>
          <motion.div
            key="form-content"
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ type: 'spring', damping: 28, stiffness: 300, mass: 0.8 }}
            className="bg-brand-dark/95 backdrop-blur-xl rounded-3xl p-6 md:p-8 w-full max-w-3xl mx-auto relative border border-white/[0.05] shadow-[inset_0_1px_0_rgba(255,255,255,0.05),inset_0_-1px_0_rgba(0,0,0,0.1),0_8px_32px_rgba(0,0,0,0.3)] max-h-[90dvh] md:max-h-[85dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={onClose}
              type="button"
              aria-label={t('common.close')}
              disabled={loading}
              className="absolute top-4 end-4 w-9 h-9 flex items-center justify-center rounded-full text-brand-muted hover:text-brand-light hover:bg-brand-surface-hover transition-all duration-150 active:scale-[0.92]"
            >
              <X size={18} weight="bold" />
            </button>

            <h2 className="mb-6 pe-10 text-xl md:text-2xl font-bold text-brand-accent tracking-tight">{t('purchases.addInvoice')}</h2>

            {error && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="mb-5 p-4 bg-status-danger/6 border border-red-800/30 rounded-xl text-status-danger text-sm flex items-start gap-2.5"
              >
                <WarningCircle size={20} weight="fill" className="shrink-0 mt-0.5" />
                <span>{error}</span>
              </motion.div>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
              <fieldset disabled={!!unconfirmed || loading} className="space-y-6">
              {(!Number.isFinite(exchangeRate) || exchangeRate <= 0) && (
                <p role="alert" className="text-sm text-status-danger">{t('settings.rateUnavailable')}</p>
              )}
              <POFormHeader
                supplierId={formData.supplier_id}
                suppliers={suppliers}
                onChange={handleSupplierChange}
              />

              <div>
                <div className="flex items-center justify-between mb-3">
                  <label className="text-sm font-semibold text-brand-accent tracking-wide uppercase">{t('purchases.items')}</label>
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="text-xs font-medium text-brand-accent hover:text-[var(--clr-accent-hover)] transition-colors flex items-center gap-1"
                  >
                    <Plus size={14} weight="bold" />
                    {t('purchases.addItem')}
                  </button>
                </div>
                <div className="space-y-3">
                  {formData.items.map((item, index) => (
                    <POItemRow
                      key={item._key}
                      item={item}
                      index={index}
                      products={products}
                      exchangeRate={exchangeRate}
                      canRemove={formData.items.length > 1}
                      onItemChange={handleItemChange}
                      onRemove={() => handleRemoveItem(item._key)}
                      onNewProduct={() => setShowNewProduct(true)}
                    />
                  ))}
                </div>
              </div>

              <div className="bg-brand-black/30 rounded-xl border border-brand-border/50 p-4">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium text-brand-muted uppercase tracking-wider">{t('common.total')} USD</span>
                  <span className="text-lg font-bold font-mono text-brand-accent">${totalUsd.toFixed(2)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-brand-muted uppercase tracking-wider">{t('common.total')} SYP</span>
                  <span className="text-lg font-bold font-mono text-brand-light">{totalSyp.toFixed(2)}</span>
                </div>
              </div>
              </fieldset>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 bg-brand-accent text-brand-on-accent font-semibold rounded-xl hover:bg-[var(--clr-accent-hover)] hover:shadow-[0_0_20px_-4px_rgba(6,61,57,0.25)] transition-all duration-300 ease-out-expo disabled:opacity-40 active:scale-[0.98]"
              >
                {loading ? t('common.saving') : t('purchases.createInvoice')}
              </button>
            </form>

            <NewProductModal
              open={showNewProduct}
              onClose={() => setShowNewProduct(false)}
              onCreated={handleNewProductCreated}
              exchangeRate={exchangeRate}
            />
          </motion.div>
        </Dialog>
      )}
    </AnimatePresence>
  );
};
