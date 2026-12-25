import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { TrendUp, TrendDown, ArrowUpRight, ArrowDownRight, Bank } from '@phosphor-icons/react';
import { Skeleton } from '@/features/shared/components/Skeleton';
import type { ProfitSummary } from '@/types/reports';

interface ProfitSummaryCardProps {
  data?: ProfitSummary;
  loading: boolean;
}

const fmt = (n: number) =>
  n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const fmtCompact = (n: number) => {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return fmt(n);
};

export const ProfitSummaryCard = ({ data, loading }: ProfitSummaryCardProps) => {
  const { t } = useTranslation();

  const profitUsd = data?.profitUsd ?? 0;
  const profitSyp = data?.profitSyp ?? null;
  const isPositive = profitUsd >= 0;
  const noCostCoverage = data?.costCoverageRatio === 0;

  if (loading) {
    return (
      <div className="rounded-2xl bg-brand-dark/60 border border-brand-border/20 p-5 md:p-6 h-full shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
        <div className="flex items-center gap-3 mb-6">
          <Skeleton className="w-10 h-10 rounded-xl shrink-0" />
          <Skeleton className="h-3 w-24 rounded-md" />
        </div>
        <Skeleton className="h-10 w-40 rounded-lg mb-5" />
        <div className="flex items-center gap-3">
          <Skeleton className="h-6 w-28 rounded-lg" />
          <Skeleton className="h-6 w-6 rounded-full" />
        </div>
      </div>
    );
  }

  return (
    <motion.div
      whileHover={{ y: -3, transition: { duration: 0.25, ease: [0.16, 1, 0.3, 1] } }}
      className={`group relative rounded-2xl border p-5 md:p-6 h-full overflow-hidden transition-all duration-300 ${
        isPositive
          ? 'bg-gradient-to-br from-status-success/15 via-status-success/10 to-status-success/5 border-emerald-500/15 hover:border-emerald-500/30 hover:shadow-[0_12px_48px_-16px_rgba(16,185,129,0.2)]'
          : 'bg-gradient-to-br from-status-danger/15 via-status-danger/10 to-status-danger/5 border-red-500/15 hover:border-red-500/30 hover:shadow-[0_12px_48px_-16px_rgba(239,68,68,0.2)]'
      }`}
    >
      {/* Ambient glow */}
      <div className={`absolute -top-20 -right-20 w-40 h-40 rounded-full blur-[80px] opacity-20 transition-opacity duration-500 group-hover:opacity-30 ${
        isPositive ? 'bg-emerald-400' : 'bg-red-400'
      }`} />

      {/* Subtle grid texture */}
      <div className="absolute inset-0 opacity-[0.015]" style={{
        backgroundImage: `radial-gradient(circle at 1px 1px, ${isPositive ? 'rgba(16,185,129,0.5)' : 'rgba(239,68,68,0.5)'} 1px, transparent 0)`,
        backgroundSize: '24px 24px',
      }} />

      <div className="relative">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-all duration-300 ${
              isPositive
                ? 'bg-emerald-500/10 border-emerald-500/20 group-hover:bg-emerald-500/15 group-hover:scale-105'
                : 'bg-red-500/10 border-red-500/20 group-hover:bg-red-500/15 group-hover:scale-105'
            }`}>
              <Bank size={18} weight="duotone" className={isPositive ? 'text-status-success' : 'text-status-danger'} />
            </div>
            <span
              className="text-[11px] font-semibold text-brand-muted uppercase tracking-wider"
            >
              {t('reports.profit', 'Profit')}
            </span>
          </div>

          {/* Status pill */}
          <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wider ${
            isPositive
              ? 'bg-emerald-500/10 text-status-success border border-emerald-500/15'
              : 'bg-red-500/10 text-status-danger border border-red-500/15'
          }`}>
            {!noCostCoverage && (isPositive ? <ArrowUpRight size={10} weight="bold" /> : <ArrowDownRight size={10} weight="bold" />)}
            {noCostCoverage ? '—' : `${isPositive ? '+' : '-'}${fmt(Math.abs(profitUsd))}`}
          </div>
        </div>

        {/* Main Value — USD */}
        <div className="mb-2">
          <div className="flex items-baseline gap-2">
            {!noCostCoverage && <span className={`text-[11px] font-mono font-medium ${isPositive ? 'text-status-success' : 'text-status-danger'}`}>$</span>}
            <p className={`text-3xl md:text-[2.5rem] font-bold font-mono tracking-tight leading-none ${
              isPositive ? 'text-status-success' : 'text-status-danger'
            }`}>
              {noCostCoverage ? '—' : fmt(Math.abs(profitUsd))}
            </p>
          </div>
          <p data-contrast="profit-caption" className={`mt-1 text-xs font-medium ${isPositive ? 'text-status-success' : 'text-status-danger'}`}>
            {isPositive ? t('reports.netProfit', 'Net Profit') : t('reports.netLoss', 'Net Loss')}
          </p>
          {(data?.costCoverageRatio ?? 1) < 1 && (
            <p className="mt-1 text-[10px] text-status-warning">
              {t('reports.legacyCostCoverage', { percent: Math.round((data?.costCoverageRatio ?? 0) * 100) })}
            </p>
          )}
        </div>

        {/* Divider */}
        <div className="my-4 h-px bg-gradient-to-r from-transparent via-brand-border/20 to-transparent" />

        {/* Historical SYP profit */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className={`w-6 h-6 rounded-md flex items-center justify-center ${
              isPositive ? 'bg-emerald-500/8' : 'bg-red-500/8'
            }`}>
              {isPositive ? (
                <TrendUp size={12} weight="bold" className="text-status-success" />
              ) : (
                <TrendDown size={12} weight="bold" className="text-status-danger" />
              )}
            </div>
            <span className="text-xs text-brand-muted font-medium">
              {t('reports.historicalSyp', 'Historical SYP profit')}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className={`text-sm font-mono font-bold ${isPositive ? 'text-status-success' : 'text-status-danger'}`}>
              {profitSyp === null ? '—' : fmtCompact(profitSyp)}
            </span>
            <span className="text-[10px] text-brand-muted font-medium">ل.س</span>
          </div>
        </div>
        {profitSyp === null && <p className="mt-2 text-xs text-brand-muted">{t('reports.missingHistoricalCost', 'Historical SYP cost is unavailable for this period.')}</p>}
        {(data?.sypCoverageRatio ?? 1) < 1 && <p className="mt-2 text-xs text-status-warning">{t('reports.legacyCostCoverage', { percent: Math.round((data?.sypCoverageRatio ?? 0) * 100) })}</p>}
      </div>
    </motion.div>
  );
};
