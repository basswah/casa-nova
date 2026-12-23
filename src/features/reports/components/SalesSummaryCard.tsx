import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { Receipt, ChartLineUp } from '@phosphor-icons/react';
import { Skeleton } from '@/features/shared/components/Skeleton';
import type { SalesSummary } from '@/types/reports';

interface SalesSummaryCardProps {
  data?: SalesSummary;
  loading: boolean;
}

const fmt = (n: number) =>
  n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const fmtCompact = (n: number) => {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return fmt(n);
};

export const SalesSummaryCard = ({ data, loading }: SalesSummaryCardProps) => {
  const { t } = useTranslation();

  const totalUsd = data?.totalSalesUsd ?? 0;
  const totalSyp = data?.totalSalesSyp ?? 0;
  const txCount = data?.transactionCount ?? 0;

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
      className="group relative rounded-2xl border border-brand-border/15 bg-gradient-to-br from-brand-dark/80 via-brand-dark/60 to-brand-dark/30 p-5 md:p-6 h-full overflow-hidden hover:border-[var(--clr-accent)]/25 hover:shadow-[0_12px_48px_-16px_rgba(6,61,57,0.15)] transition-all duration-300"
    >
      {/* Ambient glow */}
      <div className="absolute -top-20 -right-20 w-40 h-40 rounded-full bg-[var(--clr-accent)] blur-[80px] opacity-[0.06] transition-opacity duration-500 group-hover:opacity-[0.1]" />

      {/* Subtle grid texture */}
      <div className="absolute inset-0 opacity-[0.012]" style={{
        backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(6,61,57,0.4) 1px, transparent 0)',
        backgroundSize: '24px 24px',
      }} />

      <div className="relative">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--clr-accent)]/8 border border-[var(--clr-accent)]/15 flex items-center justify-center shrink-0 group-hover:bg-[var(--clr-accent)]/12 group-hover:scale-105 transition-all duration-300">
              <Receipt size={18} weight="duotone" className="text-brand-accent" />
            </div>
            <span
              className="text-[11px] font-semibold text-brand-muted uppercase tracking-wider"
            >
              {t('reports.totalSales', 'Total Sales')}
            </span>
          </div>

          {/* Transaction count pill */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--clr-accent)]/8 text-xs font-semibold text-brand-accent border border-[var(--clr-accent)]/10">
            <Receipt size={10} weight="bold" />
            <span data-contrast="sales-count">{t('reports.transactionCount', { count: txCount })}</span>
          </div>
        </div>

        {/* Main Value — USD */}
        <div className="mb-2">
          <div className="flex items-baseline gap-2">
            <span className="text-[11px] font-mono font-medium text-[var(--clr-accent)]/50">$</span>
            <p className="text-3xl md:text-[2.5rem] font-bold font-mono tracking-tight leading-none text-brand-accent">
              {fmt(totalUsd)}
            </p>
          </div>
          <p data-contrast="sales-caption" className="mt-1 text-sm font-medium text-brand-accent">
            {t('reports.totalRevenue', 'Total Revenue')}
          </p>
        </div>

        {/* Divider */}
        <div className="my-4 h-px bg-gradient-to-r from-transparent via-brand-border/20 to-transparent" />

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-md flex items-center justify-center bg-[var(--clr-accent)]/6">
              <ChartLineUp size={12} weight="bold" className="text-[var(--clr-accent)]/50" />
            </div>
            <span className="text-xs text-brand-muted font-medium">
              {t('reports.totalSales', 'Total Sales')}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-mono font-bold text-[var(--clr-accent)]/70">
              {fmtCompact(totalSyp)}
            </span>
            <span className="text-[10px] text-brand-muted font-medium">ل.س</span>
          </div>
        </div>
      </div>
    </motion.div>
  );
};
