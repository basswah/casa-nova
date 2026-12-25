import { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { motion, type Easing } from 'framer-motion';
import {
  Receipt,
  ArrowLeft,
  MagnifyingGlass,
  CurrencyDollar,
  Wallet,
  ArrowCounterClockwise,
  CalendarBlank,
  Hash,
  Tag,
} from '@phosphor-icons/react';
import { useReturns } from '@/features/sales/hooks/useReturns';
import { useProductNames } from '@/features/inventory/hooks/useProductNames';
import { Skeleton } from '@/features/shared/components/Skeleton';
import { EmptyState } from '@/features/shared/components/EmptyState';
import { QueryErrorState } from '@/features/shared/components/QueryErrorState';
import { formatStoreDisplayDate } from '@/lib/display-date';
import { formatStoreDate } from '@/lib/store-day';

const easeOutExpo: Easing = [0.16, 1, 0.3, 1];

const fadeSlideUp = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.4, ease: easeOutExpo } },
};

const stagger = {
  animate: { transition: { staggerChildren: 0.06 } },
};

export const ReturnsHistoryPage = () => {
  const { t, i18n } = useTranslation();
  const language = i18n?.resolvedLanguage ?? i18n?.language ?? 'en';
  const { data, isLoading, error, refetch } = useReturns();
  const returns = useMemo(() => data?.records ?? [], [data]);
  const { data: allProducts, isLoading: namesLoading, error: namesError, refetch: refetchNames } = useProductNames();
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(50);

  const productNameMap = useMemo(() => {
    const map = new Map<string, string>();
    if (allProducts) {
      for (const p of allProducts) map.set(p.id, p.name);
    }
    return map;
  }, [allProducts]);

  useEffect(() => { document.title = `${t('nav.title')} — ${t('returns.title')}`; }, [t]);

  const filteredReturns = useMemo(() => {
    if (!searchQuery) return returns;
    const q = searchQuery.trim().toLowerCase();
    return returns.filter((r) => {
      const name = r.product_name_snapshot ?? productNameMap.get(r.product_id) ?? '';
      const instant = new Date(r.created_at);
      const storeDay = Number.isFinite(instant.getTime()) ? formatStoreDate(instant) : '';
      return (
        r.so_id.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        name.toLowerCase().includes(q) ||
        formatStoreDisplayDate(r.created_at, language).toLowerCase().includes(q) ||
        storeDay.includes(q) ||
        r.reason?.toLowerCase().includes(q)
      );
    });
  }, [returns, searchQuery, productNameMap, language]);

  const totalCount = filteredReturns.length;
  const totalUsd = useMemo(
    () => filteredReturns.reduce((s, r) => s + (r.refund_usd ?? 0), 0),
    [filteredReturns],
  );
  const totalSyp = useMemo(
    () => filteredReturns.reduce((s, r) => s + (r.refund_syp ?? 0), 0),
    [filteredReturns],
  );
  const hasUnverifiedRefunds = filteredReturns.some(r => r.refund_usd == null || r.refund_syp == null);
  const hasUsd = filteredReturns.some(r => r.refund_usd != null);
  const hasSyp = filteredReturns.some(r => r.refund_syp != null);
  const productName = (row: typeof returns[number]) => row.product_name_snapshot
    ?? productNameMap.get(row.product_id) ?? row.product_id;

  const formatDate = (dateStr: string) => formatStoreDisplayDate(dateStr, language);

  return (
    <>
      <div className="max-w-5xl mx-auto space-y-6 md:space-y-8 min-h-[100dvh]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <Link
              to="/sales"
              className="inline-flex items-center gap-1.5 text-[10px] font-medium text-brand-muted hover:text-brand-accent transition-colors duration-200 mb-2 tracking-wide uppercase"
            >
              <ArrowLeft size={12} weight="bold" />
              {t('returns.backToSales', { defaultValue: 'Back to Sales' })}
            </Link>
            <h1 className="text-xl md:text-2xl font-bold text-brand-light tracking-tight">
              {t('returns.title')}
            </h1>
            <p className="text-xs md:text-sm text-brand-muted mt-1 tracking-tight">
              {!isLoading && !error && <>{totalCount} {t('returns.lines')} &middot; {new Set(filteredReturns.map(r => r.so_id)).size} {t('returns.invoices')}</>}
            </p>
          </div>
          <div className="relative w-full sm:w-56">
            <div aria-hidden="true" className="absolute inset-y-0 start-0 ps-3.5 flex items-center pointer-events-none text-brand-muted">
              <MagnifyingGlass size={14} weight="bold" />
            </div>
            <label htmlFor="returns-search" className="sr-only">{t('common.search')}</label>
            <input
              id="returns-search"
              type="text"
              placeholder={t('common.search')}
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setVisibleCount(50); }}
              className="w-full ps-10 pe-4 py-2.5 bg-brand-dark/60 backdrop-blur-sm border border-brand-border/40 rounded-xl text-sm text-brand-light placeholder-brand-muted focus:outline-none focus:ring-2 focus:ring-brand-accent/20 focus:border-brand-accent/50 hover:border-brand-accent/20 transition-all duration-300 ease-out-expo shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
            />
          </div>
        </div>

        {namesError && <QueryErrorState onRetry={() => void refetchNames()} />}
        {data?.invalidCount ? <p role="status" className="text-sm text-status-danger">{t('returns.invalidRows', { count: data.invalidCount })}{' '}
          <button type="button" className="underline" onClick={() => void refetch()}>{t('common.retry')}</button></p> : null}
        {error ? <QueryErrorState onRetry={() => void refetch()} /> : isLoading ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="bg-brand-dark/60 rounded-xl border border-brand-border/30 p-5 space-y-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                  <Skeleton className="h-3 w-20 rounded-md" />
                  <Skeleton className="h-7 w-28 rounded-lg" />
                  <Skeleton className="h-3 w-32 rounded-md" />
                </div>
              ))}
            </div>
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="bg-brand-dark/60 rounded-xl border border-brand-border/30 p-4 space-y-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                  <div className="flex justify-between items-center">
                    <Skeleton className="h-4 w-32 rounded-md" />
                    <Skeleton className="h-4 w-20 rounded-md" />
                  </div>
                  <div className="flex gap-3">
                    <Skeleton className="h-3 w-24 rounded-md" />
                    <Skeleton className="h-3 w-24 rounded-md" />
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : filteredReturns.length === 0 ? (
          searchQuery.trim() && namesLoading ? <p role="status">{t('common.loading')}</p>
            : data?.invalidCount || (namesError && searchQuery.trim()) ? null
            : <EmptyState title={t(searchQuery.trim() ? 'returns.noSearchResults' : 'returns.noReturns')} />
        ) : (
          <>
            <motion.div
              className="grid grid-cols-1 sm:grid-cols-3 gap-4"
              variants={stagger}
              initial="initial"
              animate="animate"
            >
              <motion.div
                variants={fadeSlideUp}
                className="rounded-xl border border-brand-border/40 bg-brand-dark p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
              >
                <div className="flex items-center gap-2.5 mb-3">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-brand-accent/10">
                    <ArrowCounterClockwise size={16} weight="duotone" className="text-brand-accent" />
                  </div>
                  <span className="text-[10px] font-medium text-brand-muted/60 uppercase tracking-widest">{t('returns.returns')}</span>
                </div>
                <p className="text-xl md:text-2xl font-bold font-mono text-brand-light tracking-tight">{totalCount}</p>
                  <p className="text-[10px] text-brand-muted mt-1 tracking-tight">{t('returns.lines')}</p>
              </motion.div>

              <motion.div
                variants={fadeSlideUp}
                className="rounded-xl border border-brand-border/40 bg-brand-dark p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
              >
                <div className="flex items-center gap-2.5 mb-3">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-status-success/6">
                    <CurrencyDollar size={16} weight="duotone" className="text-status-success" />
                  </div>
                  <span className="text-[10px] font-medium text-brand-muted/60 uppercase tracking-widest">USD</span>
                </div>
                <p className="text-xl md:text-2xl font-bold font-mono text-brand-light tracking-tight">{hasUsd ? `$${totalUsd.toFixed(2)}` : '—'}</p>
                <p className="text-[10px] text-brand-muted mt-1 tracking-tight">{t('reports.totalUsd')}</p>
              </motion.div>

              <motion.div
                variants={fadeSlideUp}
                className="rounded-xl border border-brand-border/40 bg-brand-dark p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
              >
                <div className="flex items-center gap-2.5 mb-3">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-brand-accent/10">
                    <Wallet size={16} weight="duotone" className="text-brand-accent" />
                  </div>
                  <span className="text-[10px] font-medium text-brand-muted/60 uppercase tracking-widest">SYP</span>
                </div>
                <p className="text-xl md:text-2xl font-bold font-mono text-brand-light tracking-tight">{hasSyp ? totalSyp.toLocaleString() : '—'}</p>
                <p className="text-[10px] text-brand-muted mt-1 tracking-tight">{t('reports.totalSyp')}</p>
              </motion.div>
            </motion.div>

            {hasUnverifiedRefunds && (
              <p className="text-sm text-brand-muted" role="status">{t('returns.unverifiedRefunds')}</p>
            )}
            <div className="hidden md:block rounded-xl border border-brand-border/40 bg-brand-dark overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-brand-black/30">
                      <th className="px-4 py-3 text-left text-[10px] font-medium text-brand-muted uppercase tracking-widest">
                        <span className="inline-flex items-center gap-1.5"><CalendarBlank size={12} weight="bold" />{t('returns.returnDate')}</span>
                      </th>
                      <th className="px-4 py-3 text-left text-[10px] font-medium text-brand-muted uppercase tracking-widest">
                        <span className="inline-flex items-center gap-1.5"><CalendarBlank size={12} weight="bold" />{t('returns.saleDate')}</span>
                      </th>
                      <th className="px-4 py-3 text-left text-[10px] font-medium text-brand-muted uppercase tracking-widest">
                        <span className="inline-flex items-center gap-1.5"><Hash size={12} weight="bold" />{t('returns.invoice')}</span>
                      </th>
                      <th className="px-4 py-3 text-left text-[10px] font-medium text-brand-muted uppercase tracking-widest">
                        <span className="inline-flex items-center gap-1.5"><Tag size={12} weight="bold" />{t('common.name')}</span>
                      </th>
                      <th className="px-4 py-3 text-center text-[10px] font-medium text-brand-muted uppercase tracking-widest">{t('common.quantity')}</th>
                      <th className="px-4 py-3 text-right text-[10px] font-medium text-brand-muted uppercase tracking-widest">USD</th>
                      <th className="px-4 py-3 text-right text-[10px] font-medium text-brand-muted uppercase tracking-widest">SYP</th>
                      <th className="px-4 py-3 text-right text-[10px] font-medium text-brand-muted uppercase tracking-widest">{t('returns.reason')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-border/20">
                    {filteredReturns.slice(0, visibleCount).map((r, idx) => (
                      <tr
                        key={r.id}
                        className="hover:bg-brand-black/20 transition-colors duration-150"
                        style={{ animation: `fade-slide-up 0.3s ease-out ${idx * 0.03}s both` }}
                      >
                        <td className="px-4 py-3 text-xs text-brand-muted/60 font-mono whitespace-nowrap">{formatDate(r.created_at)}</td>
                        <td className="px-4 py-3 text-xs text-brand-muted/60 font-mono whitespace-nowrap">
                          {r.sales_orders?.order_date ? formatDate(r.sales_orders.order_date) : '—'}
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            to={`/sales?order=${encodeURIComponent(r.so_id)}`}
                            className="text-xs font-mono text-brand-accent/80 hover:text-brand-accent transition-colors truncate max-w-[100px] inline-block"
                          >
                            {r.so_id.slice(0, 8)}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-xs text-brand-light/80 font-medium break-words max-w-[200px]">
                          {productName(r)}
                          {r.snapshot_source !== 'sale_transaction' && <span className="block text-[10px] text-brand-muted">{t('sales.unverifiedName')}</span>}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="inline-flex items-center justify-center min-w-[24px] h-6 rounded-md bg-brand-black/40 text-[11px] font-mono text-brand-light/80 font-medium leading-none px-1.5">
                            {r.quantity}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-xs font-mono text-brand-light/70 tabular-nums">
                          {r.refund_usd == null ? '—' : `$${r.refund_usd.toFixed(2)}`}
                        </td>
                        <td className="px-4 py-3 text-right text-xs font-mono text-brand-muted/60 tabular-nums">
                          {r.refund_syp == null ? '—' : r.refund_syp.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right text-[10px] text-brand-muted italic max-w-[200px] break-words">
                          {r.reason || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="md:hidden space-y-3">
              {filteredReturns.slice(0, visibleCount).map((r, idx) => (
                <motion.div
                  key={r.id}
                  variants={fadeSlideUp}
                  initial="initial"
                  animate="animate"
                  className="rounded-xl border border-brand-border/40 bg-brand-dark p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
                  style={{ animation: `fade-slide-up 0.3s ease-out ${idx * 0.04}s both` }}
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-brand-accent/8 flex items-center justify-center">
                        <Receipt size={12} weight="duotone" className="text-brand-accent" />
                      </div>
                      <Link to={`/sales?order=${encodeURIComponent(r.so_id)}`} className="text-xs font-mono text-brand-accent/80 hover:text-brand-accent transition-colors">
                        #{r.so_id.slice(0, 8)}
                      </Link>
                    </div>
                    <span className="inline-flex items-center justify-center min-w-[20px] h-5 rounded-md bg-brand-black/40 text-[10px] font-mono text-brand-light/80 font-medium px-1.5">
                      {r.quantity}x
                    </span>
                  </div>
                  <p className="text-sm font-medium text-brand-light/80 break-words mb-2">
                    {productName(r)}
                  </p>
                  {r.snapshot_source !== 'sale_transaction' && <p className="text-[10px] text-brand-muted">{t('sales.unverifiedName')}</p>}
                  <div className="flex items-center justify-between text-[10px] text-brand-muted">
                    <span>{t('returns.returnDate')}: {formatDate(r.created_at)}</span>
                    <span>{t('returns.saleDate')}: {r.sales_orders?.order_date ? formatDate(r.sales_orders.order_date) : '—'}</span>
                  </div>
                  <div className="flex items-center justify-between mt-2 pt-2 border-t border-brand-border/20">
                    <div className="flex gap-3">
                      <span className="text-xs font-mono text-brand-light font-semibold">{r.refund_usd == null ? '—' : `$${r.refund_usd.toFixed(2)}`}</span>
                      <span className="text-xs font-mono text-brand-muted/60">{r.refund_syp == null ? '—' : r.refund_syp.toLocaleString()} SYP</span>
                    </div>
                    {r.reason && (
                      <span className="text-[10px] text-brand-muted italic break-words min-w-0">{r.reason}</span>
                    )}
                  </div>
                </motion.div>
              ))}
            </div>
            {filteredReturns.length > visibleCount && <button type="button" className="text-sm text-brand-accent underline"
              onClick={() => setVisibleCount(count => count + 50)}>{t('returns.showMore')}</button>}
          </>
        )}
      </div>
    </>
  );
};
