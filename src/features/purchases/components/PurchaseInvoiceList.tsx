import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { MagnifyingGlass } from '@phosphor-icons/react';
import { usePurchaseOrders } from '@/features/purchases/hooks/usePurchaseOrders';
import { useUpdatePurchaseOrderStatus } from '@/features/purchases/hooks/useUpdatePurchaseOrderStatus';
import { useToastStore } from '@/features/shared/store/toastSlice';
import { EmptyState } from '@/features/shared/components/EmptyState';
import { QueryErrorState } from '@/features/shared/components/QueryErrorState';
import { formatStoreDisplayDate } from '@/lib/display-date';
import { purchaseStatusKey } from '@/features/purchases/utils/purchase-status';
import type { PurchaseOrder } from '@/types/purchases';

interface PurchaseInvoiceListProps {
  onView: (id: string) => void;
  onAddInvoice: () => void;
}

type FilterStatus = 'all' | 'pending' | 'received' | 'cancelled';

export const PurchaseInvoiceList = ({ onView, onAddInvoice }: PurchaseInvoiceListProps) => {
  const { t, i18n } = useTranslation();
  const { data: orders = [], isLoading, error, refetch } = usePurchaseOrders();
  const updateOrderStatus = useUpdatePurchaseOrderStatus();
  const addToast = useToastStore((s) => s.addToast);
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('all');
  const [search, setSearch] = useState('');

  const filteredOrders = orders.filter((order) => {
    if (filterStatus !== 'all' && order.status !== filterStatus) return false;
    if (!search) return true;
    const q = search.trim().toLowerCase();
    return (
      order.supplier?.name?.toLowerCase().includes(q) ||
      order.id.toLowerCase().includes(q) ||
      order.total_usd.toFixed(2).includes(q)
    );
  });

  const handleDeleteRequest = (order: PurchaseOrder) => {
    if (order.status === 'pending' && confirm(t('purchases.cancelPendingConfirm'))) {
      updateOrderStatus.mutateAsync({ id: order.id, status: 'cancelled' })
        .then(() => addToast(t('common.success'), 'success'))
        .catch((err: unknown) => addToast(err instanceof Error ? err.message : t('common.error'), 'error'));
    }
  };

  const filterTabs: { key: FilterStatus; label: string }[] = [
    { key: 'all', label: t('purchases.filterAll') },
    { key: 'pending', label: t('purchases.filterPending') },
    { key: 'received', label: t('purchases.filterReceived') },
    { key: 'cancelled', label: t('purchases.filterCancelled') },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
        <div className="relative w-full sm:max-w-xs">
          <div aria-hidden="true" className="absolute inset-y-0 start-0 ps-3.5 flex items-center pointer-events-none text-brand-muted">
            <MagnifyingGlass size={16} />
          </div>
          <label htmlFor="inv-search" className="sr-only">{t('common.search')}</label>
          <input
            id="inv-search"
            type="text"
            placeholder={t('common.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full ps-10 pe-4 py-2.5 bg-brand-dark border border-brand-border rounded-xl text-sm text-brand-light placeholder-brand-muted hover:border-brand-accent/20 focus:outline-none focus:ring-2 focus:ring-brand-accent/25 focus:border-brand-accent/60 transition-all duration-300 ease-out-expo"
          />
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-brand-dark rounded-xl border border-brand-border">
          {filterTabs.map((tab) => {
            const count = tab.key === 'all'
              ? orders.length
              : orders.filter((o) => o.status === tab.key).length;
            const isActive = filterStatus === tab.key;
            return (
              <button
                key={tab.key}
                aria-pressed={isActive}
                onClick={() => setFilterStatus(tab.key)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all duration-300 ease-out-expo active:scale-[0.97] flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-brand-accent text-brand-on-accent shadow-sm'
                    : 'text-brand-muted hover:text-brand-light'
                }`}
              >
                {tab.label}
                <span className={`text-[10px] font-mono ${isActive ? 'text-brand-on-accent/60' : 'text-brand-muted'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {isLoading && (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-14 bg-gradient-to-r from-brand-surface-hover via-brand-dark to-brand-surface-hover rounded-xl bg-[length:200%_100%] animate-[shimmer_2s_ease-in-out_infinite]"
              style={{ animationDelay: `${i * 0.1}s` }}
            />
          ))}
        </div>
      )}

      {error && <QueryErrorState onRetry={() => void refetch()} />}

      {!isLoading && !error && filteredOrders.length === 0 && (
        <EmptyState
          title={search ? t('common.noResults') : t('purchases.noInvoices')}
          description={search ? t('common.tryDifferentSearch') : t('purchases.emptyDescription', 'Create your first invoice to start tracking incoming stock')}
          action={!search ? { label: t('purchases.addInvoice'), onClick: onAddInvoice } : undefined}
        />
      )}

      <AnimatePresence mode="wait">
        {!isLoading && filteredOrders.length > 0 && (
          <motion.div
            key={`${filterStatus}-${search}`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredOrders.map((order, index) => (
                <motion.div
                  key={order.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1], delay: index * 0.04 }}
                  onClick={() => onView(order.id)}
                  className="bg-brand-dark rounded-2xl border border-brand-border/40 p-5 hover:border-brand-accent/30 hover:shadow-[var(--shadow-hover)] transition-all duration-300 ease-out-expo cursor-pointer"
                >
                  <div className="flex items-start justify-between mb-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-mono text-brand-muted/60">{order.id.slice(0, 8)}</span>
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold font-mono border ${
                          order.status === 'received' ? 'bg-status-success/6 text-status-success border-green-800/30' :
                          order.status === 'cancelled' ? 'bg-status-danger/6 text-status-danger border-red-800/30' :
                          'bg-status-warning/6 text-status-warning border-yellow-800/30'
                        }`}>
                          {t(purchaseStatusKey(order.status))}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-brand-light truncate">
                        {order.supplier?.name || t('purchases.noSupplier')}
                      </p>
                      <p className="text-xs text-brand-muted/60 font-mono mt-0.5">
                        {formatStoreDisplayDate(order.order_date, i18n?.resolvedLanguage ?? i18n?.language ?? 'en')}
                      </p>
                    </div>
                  </div>

                  <div className="mb-4">
                    <div className="flex items-baseline justify-between mb-2">
                      <span className="text-xs font-medium text-brand-muted/60 uppercase tracking-wider">{t('common.total')} (USD)</span>
                    </div>
                    <div className="text-2xl font-bold font-mono text-brand-accent tracking-tight">
                      ${order.total_usd.toFixed(2)}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-baseline justify-between mb-2">
                      <span className="text-xs font-medium text-brand-muted/60 uppercase tracking-wider">{t('common.total')} (SYP)</span>
                    </div>
                    <div className="text-lg font-bold font-mono text-brand-light">
                      {order.total_syp.toLocaleString()}
                    </div>
                  </div>

                  <div className="flex gap-2 pt-4 border-t border-brand-border/50">
                    <button
                      onClick={() => onView(order.id)}
                      className="flex-1 px-3 py-2 text-xs font-medium text-brand-accent bg-brand-accent/5 hover:bg-brand-accent/10 rounded-xl transition-all duration-200 active:scale-[0.97]"
                    >
                      {t('common.view')}
                    </button>
                    {order.status === 'pending' && (
                      <button
                        onClick={(event) => { event.stopPropagation(); handleDeleteRequest(order); }}
                        className="flex-1 px-3 py-2 text-xs font-medium text-status-danger bg-red-400/5 hover:bg-red-400/10 rounded-xl transition-all duration-200 active:scale-[0.97]"
                      >
                        {t('common.cancel')}
                      </button>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
