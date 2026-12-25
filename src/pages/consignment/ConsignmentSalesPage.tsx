import { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import {
  Tag,
  MagnifyingGlass,
  Check,
  Clock,
  Package,
  Receipt,
  CaretDown,
  UserCircle,
} from '@phosphor-icons/react';
import { useConsignmentSales, type ConsignmentSaleItem, type SupplierSettlement } from '@/features/consignment/hooks/useConsignmentSales';
import { useSettleAllForSupplier } from '@/features/consignment/hooks/useConsignmentSales';
import { EmptyState } from '@/features/shared/components/EmptyState';
import { QueryErrorState } from '@/features/shared/components/QueryErrorState';
import { Skeleton } from '@/features/shared/components/Skeleton';
import { useToastStore } from '@/features/shared/store/toastSlice';
import { SettlementReviewDialog } from '@/features/consignment/components/SettlementReviewDialog';

const easeOutExpo: [number, number, number, number] = [0.16, 1, 0.3, 1];

const fadeSlideUp = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.4, ease: easeOutExpo } },
};

const stagger = {
  animate: { transition: { staggerChildren: 0.06 } },
};

const itemCostUsd = (item: ConsignmentSaleItem) => item.cost_usd === null ? 0
  : item.kind === 'return_adjustment' ? item.line_total_usd : Math.round(item.cost_usd * item.quantity * 100) / 100;
const itemCostSyp = (item: ConsignmentSaleItem) => item.cost_syp === null ? 0
  : item.kind === 'return_adjustment' ? item.line_total_syp : Math.round(item.cost_syp * item.quantity);
const MoneyPair = ({ usd, syp }: { usd: number; syp: number }) => (
  <span className="inline-flex flex-col font-mono tabular-nums">
    <bdi dir="ltr">${usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</bdi>
    <bdi dir="ltr" className="text-xs text-brand-muted">{syp.toLocaleString()} ل.س</bdi>
  </span>
);

export const ConsignmentSalesPage = () => {
  const { t } = useTranslation();
  const { data: sales = [], isLoading, error, refetch } = useConsignmentSales();
  const settleAllMutation = useSettleAllForSupplier();
  const addToast = useToastStore((s) => s.addToast);
  const [search, setSearch] = useState('');
  const [expandedSupplier, setExpandedSupplier] = useState<string | null>(null);
  const [review, setReview] = useState<SupplierSettlement | null>(null);

  const settlements = useMemo<SupplierSettlement[]>(() => {
    const grouped = new Map<string, ConsignmentSaleItem[]>();

    for (const item of sales) {
      const key = item.supplier_id ?? '__unverified__';
      const existing = grouped.get(key) ?? [];
      grouped.set(key, [...existing, item]);
    }

    const result: SupplierSettlement[] = [];

    for (const [supplierId, items] of grouped) {
      const supplierName = items[0]?.supplier_name ?? (supplierId === '__unverified__'
        ? t('consignment.unverifiedHistory') : t('consignment.unknownSupplier'));
      const total_quantity = items.reduce((sum, i) => sum + i.quantity, 0);
      const total_cost_usd = items.reduce((sum, i) => sum + itemCostUsd(i), 0);
      const total_cost_syp = items.reduce((sum, i) => sum + itemCostSyp(i), 0);
      const settled_quantity = items.filter((i) => i.is_settled).reduce((sum, i) => sum + i.quantity, 0);
      const unsettled_quantity = items.filter((i) => !i.is_settled).reduce((sum, i) => sum + i.quantity, 0);
      const settled_cost_usd = items.filter((i) => i.is_settled).reduce((sum, i) => sum + itemCostUsd(i), 0);
      const unsettled_cost_usd = items.filter((i) => !i.is_settled).reduce((sum, i) => sum + itemCostUsd(i), 0);

      result.push({
        supplier_id: supplierId,
        supplier_name: supplierName,
        items,
        total_quantity,
        total_cost_usd,
        total_cost_syp,
        settled_quantity,
        unsettled_quantity,
        settled_cost_usd,
        unsettled_cost_usd,
      });
    }

    return result.sort((a, b) => b.unsettled_cost_usd - a.unsettled_cost_usd);
  }, [sales, t]);

  const filteredSettlements = useMemo(() => {
    if (!search.trim()) return settlements;
    const q = search.trim().toLowerCase();
    return settlements.filter(
      (s) =>
        s.supplier_name.toLowerCase().includes(q) ||
        s.items.some(
          (i) =>
            i.product_name.toLowerCase().includes(q) ||
            (i.product_sku && i.product_sku.toLowerCase().includes(q)),
        ),
    );
  }, [settlements, search]);

  const totalUnsettled = useMemo(
    () => settlements.reduce((sum, s) => sum + s.unsettled_cost_usd, 0),
    [settlements],
  );

  const totalSettled = useMemo(
    () => settlements.reduce((sum, s) => sum + s.settled_cost_usd, 0),
    [settlements],
  );

  const saleLines = sales.filter(i => i.kind === 'sale').length;
  const adjustments = sales.filter(i => i.kind === 'return_adjustment').length;
  const verifiedSuppliers = settlements.filter(s => s.supplier_id !== '__unverified__').length;
  const verifiedItems = sales.filter(i => i.supplier_id !== null && !i.legacy_cost);
  const sumSyp = (settled: boolean) => verifiedItems.filter(i => i.is_settled === settled)
    .reduce((sum, i) => sum + itemCostSyp(i), 0);

  const handleSettleAll = async () => {
    if (!review || settleAllMutation.isPending) return;
    const supplierId = review.supplier_id;
    const settlement = settlements.find(s => s.supplier_id === supplierId);
    const pending = (s: SupplierSettlement) => s.items.filter(i => !i.is_settled);
    const signature = (s: SupplierSettlement) => JSON.stringify(pending(s)
      .map(i => [i.id, i.quantity, itemCostUsd(i), itemCostSyp(i)]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
    if (!settlement || signature(settlement) !== signature(review)) {
      setReview(null);
      addToast(t('consignment.settlementChanged'), 'error');
      return;
    }
    const unsettledItems = pending(review).filter(i => i.kind === 'sale');
    if (!pending(review).length || supplierId === '__unverified__') return;

    try {
      const result = await settleAllMutation.mutateAsync({
        supplierId,
        itemIds: unsettledItems.map((i) => i.id),
        adjustmentIds: pending(review).filter(i => i.kind === 'return_adjustment').map(i => i.id.slice('adjustment:'.length)),
        expectedUsd: Number(review.unsettled_cost_usd.toFixed(2)),
        expectedSyp: Math.round(pending(review).reduce((sum, i) => sum + itemCostSyp(i), 0)),
      });
      addToast(
        t('consignment.settledSuccess', {
          supplier: settlement.supplier_name,
          amount: result.total_cost_usd.toFixed(2),
        }),
        'success',
      );
      setReview(null);
    } catch {
      addToast(t('consignment.settleError'), 'error');
    }
  };

  return (
    <div className="min-h-[100dvh]">
      <div className="px-5 md:px-8 lg:px-12 pt-8 md:pt-12 pb-16 md:pb-24 max-w-[1600px] mx-auto">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: easeOutExpo }}
          className="mb-8 md:mb-12"
        >
          <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
            <div>
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-xl bg-brand-accent/10 border border-brand-accent/20 flex items-center justify-center">
                  <Tag size={18} weight="duotone" className="text-brand-accent" />
                </div>
                <h1 className="text-2xl md:text-3xl font-bold text-brand-light tracking-tight">
                  {t('consignment.title', 'Consignment Sales')}
                </h1>
              </div>
              <p className="text-sm text-brand-muted ml-[46px]">
                {t('consignment.subtitle', 'Track and settle consignment sales with suppliers')}
              </p>
            </div>
          </div>
        </motion.div>

      {/* Summary Cards */}
      {!isLoading && !error && <>
      <motion.div
        variants={stagger}
        initial="initial"
        animate="animate"
        className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6"
      >
        <motion.div
          variants={fadeSlideUp}
          className="rounded-2xl bg-gradient-to-br from-brand-dark to-brand-dark/60 border border-brand-border/30 p-5"
        >
          <div className="flex items-center gap-2 mb-3">
            <div className="w-9 h-9 rounded-lg bg-brand-border/20 flex items-center justify-center">
              <Receipt size={16} weight="duotone" className="text-brand-muted/60" />
            </div>
            <span className="text-[10px] font-medium text-brand-muted uppercase tracking-wider">
              {t('consignment.saleLines', 'Sale lines')}
            </span>
          </div>
          <p className="text-2xl font-bold text-brand-light font-mono">{saleLines}</p>
          <p className="text-xs text-brand-muted">{t('consignment.returnAdjustments', 'Return adjustments')}: {adjustments}</p>
        </motion.div>

        <motion.div
          variants={fadeSlideUp}
          className="rounded-2xl bg-gradient-to-br from-status-warning/13 to-status-warning/6 border border-amber-800/30 p-5"
        >
          <div className="flex items-center gap-2 mb-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/10 flex items-center justify-center">
              <Clock size={16} weight="duotone" className="text-status-warning" />
            </div>
            <span className="text-[10px] font-medium text-status-warning uppercase tracking-wider">
              {t('consignment.verifiedUnsettled')}
            </span>
          </div>
          <p className="text-2xl font-bold text-status-warning font-mono">
            ${totalUnsettled.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </p>
          <p className="text-xs text-brand-muted">{sumSyp(false).toLocaleString()} ل.س</p>
        </motion.div>

        <motion.div
          variants={fadeSlideUp}
          className="rounded-2xl bg-gradient-to-br from-status-success/13 to-status-success/6 border border-emerald-800/30 p-5"
        >
          <div className="flex items-center gap-2 mb-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 flex items-center justify-center">
              <Check size={16} weight="duotone" className="text-status-success" />
            </div>
            <span className="text-[10px] font-medium text-status-success uppercase tracking-wider">
              {t('consignment.verifiedSettled')}
            </span>
          </div>
          <p className="text-2xl font-bold text-status-success font-mono">
            ${totalSettled.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </p>
          <p className="text-xs text-brand-muted">{sumSyp(true).toLocaleString()} ل.س</p>
        </motion.div>

        <motion.div
          variants={fadeSlideUp}
          className="rounded-2xl bg-gradient-to-br from-brand-dark to-brand-dark/60 border border-brand-border/30 p-5"
        >
          <div className="flex items-center gap-2 mb-3">
            <div className="w-9 h-9 rounded-lg bg-brand-border/20 flex items-center justify-center">
              <UserCircle size={16} weight="duotone" className="text-brand-muted/60" />
            </div>
            <span className="text-[10px] font-medium text-brand-muted uppercase tracking-wider">
              {t('consignment.verifiedSuppliers', 'Verified suppliers')}
            </span>
          </div>
          <p className="text-2xl font-bold text-brand-light font-mono">{verifiedSuppliers}</p>
        </motion.div>
      </motion.div>

      {sales.some(item => item.legacy_cost) && (
        <p role="status" className="mb-6 rounded-xl border border-amber-700/40 bg-status-warning/6 p-4 text-sm text-status-warning">
          {t('consignment.unverifiedNotice')}
        </p>
      )}
      </>}

      {/* Search */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.2, ease: easeOutExpo }}
        className="mb-6"
      >
        <div className="relative">
          <div aria-hidden="true" className="absolute inset-y-0 start-0 ps-4 flex items-center pointer-events-none">
            <MagnifyingGlass size={18} weight="bold" className="text-brand-muted" />
          </div>
          <input
            type="text"
            aria-label={t('consignment.searchPlaceholder', 'Search by supplier or product...')}
            placeholder={t('consignment.searchPlaceholder', 'Search by supplier or product...')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full ps-12 pe-4 py-3 bg-brand-dark/50 border border-brand-border/40 rounded-xl text-sm text-brand-light placeholder-brand-muted focus:outline-none focus:ring-2 focus:ring-brand-accent/30 focus:border-brand-accent/50 transition-all duration-300"
          />
        </div>
      </motion.div>

      {/* Error State */}
      {error && <QueryErrorState onRetry={() => void refetch()} />}

      {/* Loading State */}
      {isLoading && (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="bg-brand-dark/60 rounded-2xl border border-brand-border/20 p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="space-y-2">
                  <Skeleton className="h-5 w-32 rounded-lg" />
                  <Skeleton className="h-3 w-20 rounded-md" />
                </div>
                <Skeleton className="h-8 w-24 rounded-lg" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-4 w-full rounded-md" />
                <Skeleton className="h-4 w-3/4 rounded-md" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !error && sales.length === 0 && (
        <EmptyState
          title={t('consignment.noSales', 'No consignment sales yet')}
          description={t('consignment.noSalesDesc', 'Sales of consignment products will appear here')}
        />
      )}

      {/* Supplier Settlements */}
      {!isLoading && !error && filteredSettlements.length > 0 && (
        <div className="space-y-4">
          {filteredSettlements.map((settlement) => {
            const isExpanded = expandedSupplier === settlement.supplier_id;
            const hasUnsettled = settlement.items.some((item) => !item.is_settled);

            return (
              <motion.div
                key={settlement.supplier_id}
                variants={fadeSlideUp}
                className="rounded-2xl bg-brand-dark/80 border border-brand-border/30 overflow-hidden"
              >
                {/* Supplier Header */}
                <button
                  onClick={() => setExpandedSupplier(isExpanded ? null : settlement.supplier_id)}
                  aria-expanded={isExpanded}
                  className="w-full p-5 flex items-center justify-between hover:bg-brand-border/10 transition-colors"
                >
                  <div className="flex items-center gap-4">
                    <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${
                      hasUnsettled ? 'bg-amber-500/10' : 'bg-emerald-500/10'
                    }`}>
                      <UserCircle size={24} weight="duotone" className={hasUnsettled ? 'text-status-warning' : 'text-status-success'} />
                    </div>
                    <div className="text-left">
                      <h3 className="text-base font-semibold text-brand-light">{settlement.supplier_name}</h3>
                      <p className="text-xs text-brand-muted">
                        {settlement.total_quantity} {t('consignment.items', 'items')} · {settlement.items.filter(i => i.kind === 'sale').length} {t('consignment.saleLines', 'Sale lines')} · {settlement.items.filter(i => i.kind === 'return_adjustment').length} {t('consignment.returnAdjustments', 'Return adjustments')}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-6">
                    <div className="text-right">
                      {settlement.supplier_id === '__unverified__' ? (
                        <p className="text-lg text-status-warning">—</p>
                      ) : hasUnsettled ? (
                        <p className="text-lg font-bold text-status-warning font-mono">
                          ${settlement.unsettled_cost_usd.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </p>
                      ) : (
                        <p className="text-lg font-bold text-status-success font-mono">
                          ${settlement.settled_cost_usd.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </p>
                      )}
                      {settlement.supplier_id !== '__unverified__' && <p className="text-xs text-brand-muted">
                        {(hasUnsettled ? settlement.items.filter(i => !i.is_settled) : settlement.items)
                          .reduce((sum, i) => sum + itemCostSyp(i), 0).toLocaleString()} ل.س
                      </p>}
                      <p className="text-[10px] text-brand-muted uppercase tracking-wider">
                        {settlement.supplier_id === '__unverified__' ? t('consignment.unverifiedHistory') : hasUnsettled ? t('consignment.due', 'Due') : t('consignment.settled', 'Settled')}
                      </p>
                    </div>
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                      isExpanded ? 'bg-brand-border/30 rotate-180' : 'bg-brand-border/20'
                    }`}>
                      <CaretDown size={16} weight="bold" className="text-brand-muted/60" />
                    </div>
                  </div>
                </button>

                {/* Expanded Content */}
                {isExpanded && (
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: 'auto' }}
                    exit={{ height: 0 }}
                    transition={{ duration: 0.3, ease: easeOutExpo }}
                    className="border-t border-brand-border/20"
                  >
                    {/* Items Table */}
                    <div className="space-y-3 p-4 md:hidden">
                      {settlement.items.map(item => <article key={item.id} className="rounded-xl border border-brand-border/30 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-brand-light">{item.product_name}</p>
                            <p className="text-xs text-brand-muted">{item.product_sku ?? '—'}</p>
                          </div>
                          <span className={`text-xs ${item.legacy_cost ? 'text-status-warning' : item.is_settled ? 'text-status-success' : 'text-status-warning'}`}>
                            {item.legacy_cost ? t('consignment.legacyCostReview') : item.is_settled ? t('consignment.settled') : t('consignment.pending')}
                          </span>
                        </div>
                        <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                          <div><dt className="text-brand-muted">{t('consignment.qty')}</dt><dd>{item.quantity}</dd></div>
                          <div><dt className="text-brand-muted">{t('consignment.costPrice')}</dt><dd>{item.cost_usd === null || item.cost_syp === null ? '—' : <MoneyPair usd={item.cost_usd} syp={item.cost_syp} />}</dd></div>
                          <div className="col-span-2"><dt className="text-brand-muted">{t('consignment.totalCost')}</dt><dd>{item.cost_usd === null || item.cost_syp === null ? '—' : <MoneyPair usd={itemCostUsd(item)} syp={itemCostSyp(item)} />}</dd></div>
                        </dl>
                        {item.kind === 'return_adjustment' && <p className="text-xs text-status-warning">{t('consignment.returnAdjustment')}</p>}
                      </article>)}
                    </div>
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full">
                        <thead>
                          <tr className="border-b border-brand-border/20">
                            <th className="text-left px-5 py-3 text-[10px] font-semibold text-brand-muted/60 uppercase tracking-wider">
                              {t('consignment.product', 'Product')}
                            </th>
                            <th className="text-center px-3 py-3 text-[10px] font-semibold text-brand-muted/60 uppercase tracking-wider">
                              {t('consignment.qty', 'Qty')}
                            </th>
                            <th className="text-right px-3 py-3 text-[10px] font-semibold text-brand-muted/60 uppercase tracking-wider">
                              {t('consignment.costPrice', 'Cost Price')}
                            </th>
                            <th className="text-right px-5 py-3 text-[10px] font-semibold text-brand-muted/60 uppercase tracking-wider">
                              {t('consignment.totalCost', 'Total Cost')}
                            </th>
                            <th className="text-center px-5 py-3 text-[10px] font-semibold text-brand-muted/60 uppercase tracking-wider">
                              {t('consignment.status', 'Status')}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {settlement.items.map((item, idx) => (
                            <tr
                              key={item.id}
                              className={`border-b border-brand-border/10 ${
                                idx === settlement.items.length - 1 ? 'border-0' : ''
                              }`}
                            >
                              <td className="px-5 py-3">
                                <div className="flex items-center gap-3">
                                  <div className="w-8 h-8 rounded-lg bg-brand-border/10 flex items-center justify-center">
                                    <Package size={14} weight="duotone" className="text-brand-muted" />
                                  </div>
                                  <div>
                                    <p className="text-sm font-medium text-brand-light">
                                      {item.kind === 'return_adjustment' && `${t('consignment.returnAdjustment', 'Return adjustment')}: `}
                                      {item.product_name}
                                    </p>
                                    <p className="text-[10px] text-brand-muted font-mono">{item.product_sku ?? '—'}</p>
                                    {item.legacy_cost && <p className="text-[10px] text-status-warning">{t('consignment.legacyCostReview', 'Legacy cost needs review')}</p>}
                                  </div>
                                </div>
                              </td>
                              <td className="text-center px-3 py-3">
                                <span className="text-sm font-mono text-brand-light">{item.quantity}</span>
                              </td>
                              <td className="text-right px-3 py-3">
                                <span className="text-sm font-mono text-brand-muted/70">
                                  {item.cost_usd === null ? '—' : <MoneyPair usd={item.cost_usd} syp={item.cost_syp ?? 0} />}
                                </span>
                              </td>
                              <td className="text-right px-5 py-3">
                                <span className="text-sm font-mono font-medium text-brand-light">
                                  {item.cost_usd === null ? '—' : <MoneyPair usd={itemCostUsd(item)} syp={itemCostSyp(item)} />}
                                </span>
                              </td>
                              <td className="text-center px-5 py-3">
                                {item.is_settled ? (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-status-success text-[10px] font-semibold">
                                    <Check size={10} weight="bold" />
                                    {t('consignment.settled', 'Settled')}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 text-status-warning text-[10px] font-semibold">
                                    <Clock size={10} weight="bold" />
                                    {t('consignment.pending', 'Pending')}
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Summary Footer */}
                    <div className="px-5 py-4 bg-brand-black/30 border-t border-brand-border/20">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex flex-wrap items-start gap-6 text-xs">
                          <div>
                            <span className="text-brand-muted">{t('consignment.settled', 'Settled')}: </span>
                            <span className="font-mono text-status-success font-medium">
                              <span className="block">{settlement.settled_quantity}</span>
                              {settlement.supplier_id !== '__unverified__' && <MoneyPair usd={settlement.settled_cost_usd}
                                syp={settlement.items.filter(i => i.is_settled).reduce((sum, i) => sum + itemCostSyp(i), 0)} />}
                            </span>
                          </div>
                          <div>
                            <span className="text-brand-muted">{t('consignment.unsettled', 'Unsettled')}: </span>
                            <span className="font-mono text-status-warning font-medium">
                              <span className="block">{settlement.unsettled_quantity}</span>
                              {settlement.supplier_id !== '__unverified__' && <MoneyPair usd={settlement.unsettled_cost_usd}
                                syp={settlement.items.filter(i => !i.is_settled).reduce((sum, i) => sum + itemCostSyp(i), 0)} />}
                            </span>
                          </div>
                        </div>
                        {hasUnsettled && settlement.supplier_id !== '__unverified__' && (
                          <motion.button
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                            onClick={() => setReview(settlement)}
                            disabled={settleAllMutation.isPending}
                            className="inline-flex items-center gap-2 px-4 py-2 bg-brand-accent text-brand-on-accent font-semibold rounded-xl hover:shadow-[0_4px_20px_-4px_rgba(245,158,11,0.4)] transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                          >
                            <Check size={14} weight="bold" />
                            {t('consignment.settleAll', 'Settle All')} (${settlement.unsettled_cost_usd.toFixed(2)})
                          </motion.button>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </motion.div>
            );
          })}
        </div>
      )}

      {/* No Results */}
      {!isLoading && !error && filteredSettlements.length === 0 && sales.length > 0 && (
        <div className="flex flex-col items-center justify-center py-16 gap-3">
          <MagnifyingGlass size={32} weight="thin" className="text-brand-muted" />
          <p className="text-sm text-brand-muted">{t('consignment.noResults', 'No results found')}</p>
        </div>
      )}
      </div>
      {review && <SettlementReviewDialog open supplier={review.supplier_name}
        usd={review.unsettled_cost_usd}
        syp={review.items.filter(i => !i.is_settled).reduce((sum, i) => sum + itemCostSyp(i), 0)}
        items={review.items.filter(i => !i.is_settled).map(i => `${i.product_name} × ${i.quantity}`)}
        pending={settleAllMutation.isPending} onClose={() => setReview(null)} onConfirm={() => void handleSettleAll()} />}
    </div>
  );
};
