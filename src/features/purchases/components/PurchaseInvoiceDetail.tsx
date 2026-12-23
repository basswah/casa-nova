import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { motion } from 'framer-motion';
import { X, XCircle, WarningCircle } from '@phosphor-icons/react';
import { usePurchaseOrder } from '@/features/purchases/hooks/usePurchaseOrders';
import { usePurchaseOrderItems } from '@/features/purchases/hooks/usePurchaseOrderItems';
import { useUpdatePurchaseOrderStatus } from '@/features/purchases/hooks/useUpdatePurchaseOrderStatus';
import { useToastStore } from '@/features/shared/store/toastSlice';
import { PODetailInfo } from '@/features/purchases/components/purchase-orders/PODetailInfo';
import { POItemsTable } from '@/features/purchases/components/purchase-orders/POItemsTable';
import { Dialog } from '@/features/shared/components/Dialog';
import { QueryErrorState } from '@/features/shared/components/QueryErrorState';

interface PurchaseInvoiceDetailProps {
  orderId: string | null;
  onClose: () => void;
}

export const PurchaseInvoiceDetail = ({ orderId, onClose }: PurchaseInvoiceDetailProps) => {
  const { t } = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const { data: order, isLoading: orderLoading, error: orderError, refetch: refetchOrder } = usePurchaseOrder(orderId);
  const { data: orderItems = [], isLoading: itemsLoading, error: itemsError, refetch: refetchItems } = usePurchaseOrderItems(orderId);
  const updateStatus = useUpdatePurchaseOrderStatus();
  const [deleting, setDeleting] = useState(false);

  if (!orderId) return null;

  const handleCancel = async () => {
    if (!order || order.status !== 'pending' || deleting) return;
    if (confirm(t('purchases.cancelPendingConfirm'))) {
      setDeleting(true);
      try {
        await updateStatus.mutateAsync({ id: order.id, status: 'cancelled' });
        onClose();
        addToast(t('common.success'), 'success');
      } catch (err) {
        addToast(err instanceof Error ? err.message : t('common.error'), 'error');
      } finally {
        setDeleting(false);
      }
    }
  };

  if (orderLoading) {
    return (
      <Dialog open label={t('purchases.invoiceDetails', 'Invoice details')} onClose={onClose}>
        <div className="bg-brand-dark/95 backdrop-blur-xl rounded-3xl p-6 md:p-8 w-full max-w-2xl mx-auto border border-white/[0.05] shadow-[inset_0_1px_0_rgba(255,255,255,0.05),inset_0_-1px_0_rgba(0,0,0,0.1),0_8px_32px_rgba(0,0,0,0.3)] animate-pulse">
          <div className="h-6 w-48 bg-brand-surface-hover rounded-xl mb-6" />
          <div className="grid grid-cols-2 gap-4 mb-6">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-14 bg-brand-surface-hover rounded-xl" />
            ))}
          </div>
          <div className="h-8 bg-brand-surface-hover rounded-xl mb-4" />
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-12 bg-brand-surface-hover rounded-xl" />
            ))}
          </div>
        </div>
      </Dialog>
    );
  }

  const error = orderError || itemsError;

  if (!order) {
    return (
      <Dialog open label={t('purchases.invoiceDetails', 'Invoice details')} onClose={onClose}>
        <div className="bg-brand-dark/95 backdrop-blur-xl rounded-3xl p-6 md:p-8 w-full max-w-md mx-auto border border-white/[0.05] shadow-[inset_0_1px_0_rgba(255,255,255,0.05),inset_0_-1px_0_rgba(0,0,0,0.1),0_8px_32px_rgba(0,0,0,0.3)] text-center">
          <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-red-500/10 flex items-center justify-center">
            <WarningCircle size={28} weight="fill" className="text-status-danger" />
          </div>
          {orderError ? <QueryErrorState onRetry={() => void refetchOrder()} /> : <p className="text-brand-muted mb-5">{t('common.noData')}</p>}
          <button onClick={onClose} className="px-5 py-2.5 bg-brand-dark border border-brand-border rounded-xl text-sm text-brand-muted hover:bg-brand-surface-hover transition-all duration-300 ease-out-expo">{t('common.close')}</button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open label={t('purchases.invoiceDetails', 'Invoice details')} onClose={onClose} dismissible={!deleting}>
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        transition={{ type: 'spring', damping: 28, stiffness: 300, mass: 0.8 }}
        className="bg-brand-dark/95 backdrop-blur-xl rounded-3xl p-6 md:p-8 w-full max-w-3xl mx-auto border border-white/[0.05] shadow-[inset_0_1px_0_rgba(255,255,255,0.05),inset_0_-1px_0_rgba(0,0,0,0.1),0_8px_32px_rgba(0,0,0,0.3)] max-h-[90dvh] md:max-h-[85dvh] overflow-y-auto relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label={t('common.close')}
          type="button"
          className="absolute top-4 end-4 w-9 h-9 flex items-center justify-center rounded-full text-brand-muted hover:text-brand-light hover:bg-brand-surface-hover transition-all duration-150 active:scale-[0.92]"
        >
          <X size={18} weight="bold" />
        </button>

        <h2 className="mb-6 pe-10 text-xl md:text-2xl font-bold text-brand-accent tracking-tight">
          {t('purchases.invoiceDetails')}
        </h2>

        {error && <QueryErrorState onRetry={() => { if (orderError) void refetchOrder(); if (itemsError) void refetchItems(); }} />}

        <PODetailInfo order={order} />

        <section className="mt-5 rounded-xl border border-brand-accent/30 p-4">
          <h3 className="text-sm font-semibold text-brand-accent">{t('purchases.invoiceTotal')}</h3>
          <div className="mt-2 flex flex-wrap gap-4 font-mono text-brand-light">
            <span>${order.total_usd.toFixed(2)} USD</span>
            <span>{order.total_syp.toLocaleString()} SYP</span>
          </div>
        </section>

        <div className="mt-6">
          <h3 className="text-sm font-semibold text-brand-accent tracking-wide uppercase mb-4">
            {t('purchases.items')}
            {!itemsLoading && !itemsError && <span className="text-brand-muted font-mono text-xs ms-2">({orderItems.length})</span>}
          </h3>
          {itemsLoading && <p role="status" className="text-sm text-brand-muted">{t('common.loading')}</p>}
          {!itemsLoading && !itemsError && <POItemsTable items={orderItems} />}
        </div>

        {order.status === 'received' && (
          <p className="mt-6 text-sm text-brand-muted">{t('purchases.receivedCancellationNotice')}</p>
        )}
        {order.status === 'pending' && (
          <div className="mt-6 pt-6 border-t border-brand-border/50">
            <button
              onClick={handleCancel}
              disabled={deleting}
              className="w-full py-3 bg-red-600 text-white rounded-xl text-sm font-semibold hover:bg-red-500 transition-all duration-300 ease-out-expo disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.97] flex items-center justify-center gap-2"
            >
              <XCircle size={18} weight="bold" />
              {deleting ? t('common.cancelling') : t('purchases.cancelInvoice')}
            </button>
          </div>
        )}
      </motion.div>
    </Dialog>
  );
};
