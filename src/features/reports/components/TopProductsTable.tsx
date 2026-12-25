import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { ChartBar, Medal, Trophy, Crown, Medal as MedalIcon } from '@phosphor-icons/react';
import type { TopProduct } from '@/types/reports';

interface TopProductsTableProps {
  data?: TopProduct[];
  loading: boolean;
  compact?: boolean;
}

const easeOutExpo = [0.16, 1, 0.3, 1] as const;

const rowVariant = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.35, ease: easeOutExpo } },
};

const RANK_STYLES = [
  { bg: 'bg-gradient-to-br from-amber-500/20 to-orange-500/10', text: 'text-status-warning', icon: Crown, border: 'border-amber-500/20' },
  { bg: 'bg-gradient-to-br from-slate-400/15 to-slate-500/5', text: 'text-brand-muted', icon: Trophy, border: 'border-slate-400/15' },
  { bg: 'bg-gradient-to-br from-orange-700/15 to-orange-800/5', text: 'text-status-warning', icon: MedalIcon, border: 'border-orange-700/15' },
];

const formatCurrency = (n: number) =>
  n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const TopProductsTable = ({ data, loading, compact }: TopProductsTableProps) => {
  const { t } = useTranslation();

  if (loading) {
    if (compact) {
      return (
        <div className="rounded-2xl bg-brand-dark/60 border border-brand-border/20 p-5 h-full shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-xl bg-brand-border/10 animate-pulse shrink-0" />
            <div className="space-y-1.5">
              <div className="h-3 w-20 bg-brand-border/15 rounded-md animate-pulse" />
              <div className="h-2.5 w-32 bg-brand-border/10 rounded-md animate-pulse" />
            </div>
          </div>
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 bg-brand-border/8 rounded-xl animate-pulse" />
            ))}
          </div>
        </div>
      );
    }
    return (
      <div className="rounded-2xl bg-brand-dark/60 border border-brand-border/20 p-5 space-y-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-14 bg-brand-border/8 rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!data?.length) {
    if (compact) {
      return (
        <div className="rounded-2xl bg-brand-dark/60 border border-brand-border/20 flex flex-col items-center justify-center text-center py-10 h-full shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
          <div className="w-12 h-12 rounded-xl bg-brand-border/10 border border-brand-border/20 flex items-center justify-center text-brand-muted mb-3">
            <ChartBar size={20} weight="duotone" />
          </div>
          <p className="text-xs text-brand-muted">
            {t('reports.noSales')}
          </p>
        </div>
      );
    }
    return (
      <div className="rounded-2xl bg-brand-dark/60 border border-brand-border/20 flex flex-col items-center justify-center text-center py-16 md:py-20 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
        <div className="w-16 h-16 rounded-2xl bg-brand-border/10 border border-brand-border/20 flex items-center justify-center text-brand-muted mb-4">
          <ChartBar size={28} weight="duotone" />
        </div>
        <p className="text-sm text-brand-muted">
          {t('reports.noSales')}
        </p>
      </div>
    );
  }

  // Compact bento view — top 3 products
  if (compact) {
    return (
      <div className="rounded-2xl bg-gradient-to-br from-brand-dark/80 to-brand-dark/50 border border-brand-border/20 p-5 h-full shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        {/* Header */}
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-[var(--clr-accent)]/8 border border-[var(--clr-accent)]/15 flex items-center justify-center shrink-0">
            <Trophy size={18} weight="duotone" className="text-brand-accent" />
          </div>
          <div>
            <span
              className="text-[11px] font-semibold text-brand-muted uppercase tracking-wider block"
            >
              {t('reports.topProducts', 'Top Products')}
            </span>
            <span className="text-[10px] text-brand-muted">
              {t('reports.topThree', 'Top 3 performers')}
            </span>
          </div>
        </div>

        <AnimatePresence>
          {data.slice(0, 3).map((p, i) => {
            const rankStyle = RANK_STYLES[i] || null;
            const RankIcon = rankStyle?.icon;
            return (
              <motion.div
                key={p.productId}
                variants={rowVariant}
                initial="initial"
                animate="animate"
                transition={{ delay: i * 0.08 }}
                className="flex items-center gap-3 py-3 border-b border-brand-border/10 last:border-0 last:pb-0 first:pt-0"
              >
                {rankStyle ? (
                  <div className={`flex items-center justify-center w-8 h-8 rounded-lg ${rankStyle.bg} border ${rankStyle.border} ${rankStyle.text} shrink-0`}>
                    {RankIcon && <RankIcon size={13} weight="fill" />}
                  <span className="sr-only">#{i + 1}</span>
                  </div>
                ) : (
                  <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-brand-border/8 text-brand-muted shrink-0">
                    <span className="text-[10px] font-mono font-bold">#{i + 1}</span>
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p
                    className="text-[13px] font-medium text-brand-light/90 leading-snug truncate"
                  >
                    {p.productName}
                  </p>
                  {p.sku && <p className="text-xs text-brand-muted">{p.sku}</p>}
                  <p data-contrast="top-secondary" className="text-xs text-brand-muted font-mono mt-0.5">
                    {t('reports.soldCount', { count: p.quantitySold })} · <bdi dir="ltr">${formatCurrency(p.totalUsd)}</bdi> · <bdi dir="ltr">{formatCurrency(p.totalSyp)} ل.س</bdi>
                    <span className={p.profitUsd >= 0 ? 'text-status-success' : 'text-status-danger'}>
                      {' · '}{t('reports.profit')}{' '}
                      <bdi dir="ltr">{p.profitCoverageRatio === 0 ? '—' : `$${formatCurrency(p.profitUsd)}`}</bdi>
                    </span>
                    {p.profitSyp != null && <span className="block">{t('reports.profit')} {formatCurrency(p.profitSyp)} ل.س</span>}
                    {(p.sypCoverageRatio ?? 1) < 1 && <span className="block text-status-warning">{t('reports.legacyCostCoverage', { percent: Math.round((p.sypCoverageRatio ?? 0) * 100) })}</span>}
                    {p.profitCoverageRatio !== undefined && p.profitCoverageRatio < 1 && (
                      <span className="block text-status-warning">
                        {t('reports.legacyCostCoverage', { percent: Math.round(p.profitCoverageRatio * 100) })}
                      </span>
                    )}
                  </p>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    );
  }

  // Full table view
  return (
    <div className="rounded-2xl bg-brand-dark/60 border border-brand-border/20 overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
      <div className="space-y-3 p-4 md:hidden">
        {data.map((p, index) => <article key={p.productId} className="rounded-xl border border-brand-border/25 p-3">
          <p className="text-sm font-semibold text-brand-light">#{index + 1} {p.productName}</p>
          <p className="text-xs text-brand-muted">{p.sku ?? '—'}</p>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
            <div><dt className="text-brand-muted">{t('reports.sold')}</dt><dd>{p.quantitySold}</dd></div>
            <div><dt className="text-brand-muted">{t('reports.totalRevenue')}</dt><dd>{formatCurrency(p.totalUsd)} USD · {formatCurrency(p.totalSyp)} ل.س</dd></div>
            <div className="col-span-2"><dt className="text-brand-muted">{t('reports.profit')}</dt><dd>
              {p.profitCoverageRatio === 0 ? '—' : formatCurrency(p.profitUsd) + ' USD'} · {p.profitSyp == null ? '—' : formatCurrency(p.profitSyp) + ' ل.س'}
            </dd></div>
          </dl>
          {(p.profitCoverageRatio ?? 1) < 1 && <p className="text-xs text-status-warning">{t('reports.legacyCostCoverage', { percent: Math.round((p.profitCoverageRatio ?? 0) * 100) })}</p>}
          {(p.sypCoverageRatio ?? 1) < 1 && <p className="text-xs text-status-warning">SYP · {t('reports.legacyCostCoverage', { percent: Math.round((p.sypCoverageRatio ?? 0) * 100) })}</p>}
        </article>)}
      </div>
      <div className="hidden overflow-x-auto md:block">
        <table className="min-w-full divide-y divide-brand-border/15">
          <thead>
            <tr className="bg-brand-black/30 backdrop-blur-sm">
              <th className="hidden sm:table-cell px-4 md:px-5 py-3.5 text-left w-14">
                <span className="sr-only">{t('reports.rank')}</span>
                <Medal size={13} weight="duotone" className="text-brand-muted" />
              </th>
              <th
                className="px-4 md:px-5 py-3.5 text-left text-[10px] md:text-[11px] font-semibold text-brand-muted uppercase tracking-wider"
              >
                {t('reports.product')}
              </th>
              <th
                className="px-4 md:px-5 py-3.5 text-right text-[10px] md:text-[11px] font-semibold text-brand-muted uppercase tracking-wider"
              >
                {t('reports.sold')}
              </th>
              <th
                className="px-4 md:px-5 py-3.5 text-right text-[10px] md:text-[11px] font-semibold text-brand-muted uppercase tracking-wider"
              >
                {t('reports.totalUsd')}
              </th>
              <th
                className="table-cell px-4 md:px-5 py-3.5 text-right text-[10px] md:text-[11px] font-semibold text-brand-muted uppercase tracking-wider"
              >
                {t('reports.totalSyp')}
              </th>
              <th
                className="px-4 md:px-5 py-3.5 text-right text-[10px] md:text-[11px] font-semibold text-brand-muted uppercase tracking-wider"
              >
                {t('reports.profit', 'Profit')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-brand-border/10">
            <AnimatePresence>
              {data.map((p, i) => {
                const rankStyle = RANK_STYLES[i] || null;
                const RankIcon = rankStyle?.icon;

                return (
                  <motion.tr
                    key={p.productId}
                    variants={rowVariant}
                    initial="initial"
                    animate="animate"
                    transition={{ delay: i * 0.04 }}
                    className="group/row transition-all duration-300 hover:bg-brand-border/5"
                  >
                    {/* Rank */}
                    <td className="hidden sm:table-cell px-4 md:px-5 py-4">
                      {rankStyle ? (
                        <div className={`flex items-center justify-center w-8 h-8 rounded-lg ${rankStyle.bg} border ${rankStyle.border} ${rankStyle.text}`}>
                          {RankIcon && <RankIcon size={13} weight="fill" />}
                          <span className="sr-only">#{i + 1}</span>
                        </div>
                      ) : (
                        <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-brand-border/8 text-brand-muted">
                          <span className="text-[10px] font-mono font-bold">#{i + 1}</span>
                        </div>
                      )}
                    </td>

                    {/* Product */}
                    <td className="px-4 md:px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center text-xs font-bold font-mono shrink-0 ${
                          rankStyle
                            ? `${rankStyle.bg} ${rankStyle.text}`
                            : 'bg-brand-border/8 text-brand-muted'
                        }`}>
                          {p.productName.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p
                            className="text-sm font-medium text-brand-light/90 group-hover/row:text-brand-accent transition-colors duration-300 leading-snug truncate"
                          >
                            {p.productName}
                          </p>
                          {p.sku && (
                            <p className="block text-[10px] font-mono text-brand-muted mt-0.5">{p.sku}</p>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Quantity */}
                    <td className="px-4 md:px-5 py-4 text-right">
                      <span className="text-sm font-mono font-medium text-brand-light/75 tabular-nums">{p.quantitySold}</span>
                    </td>

                    {/* USD */}
                    <td className="px-4 md:px-5 py-4 text-right">
                      <span className="text-sm font-mono text-brand-accent tabular-nums">${formatCurrency(p.totalUsd)}</span>
                    </td>

                    {/* SYP */}
                    <td className="table-cell px-4 md:px-5 py-4 text-right">
                      <span data-contrast="top-syp" className="text-sm font-mono text-brand-muted tabular-nums">{p.totalSyp.toLocaleString()} ل.س</span>
                    </td>

                    {/* Profit */}
                    <td className="px-4 md:px-5 py-4 text-right">
                      <span className={`text-sm font-mono tabular-nums font-medium ${p.profitUsd >= 0 ? 'text-status-success' : 'text-status-danger'}`}>
                        {p.profitCoverageRatio === 0 ? '—' : `$${formatCurrency(p.profitUsd)}`}
                      </span>
                      {p.profitSyp != null && <p className="text-xs text-brand-muted">{formatCurrency(p.profitSyp)} ل.س</p>}
                      {(p.sypCoverageRatio ?? 1) < 1 && <p className="text-xs text-status-warning">{t('reports.legacyCostCoverage', { percent: Math.round((p.sypCoverageRatio ?? 0) * 100) })}</p>}
                      {p.profitCoverageRatio !== undefined && p.profitCoverageRatio < 1 && (
                        <p className="mt-1 text-[10px] text-status-warning">
                          {t('reports.legacyCostCoverage', { percent: Math.round(p.profitCoverageRatio * 100) })}
                        </p>
                      )}
                    </td>
                  </motion.tr>
                );
              })}
            </AnimatePresence>
          </tbody>
        </table>
      </div>
    </div>
  );
};
