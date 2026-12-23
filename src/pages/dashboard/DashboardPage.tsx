import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useDashboard } from '@/features/dashboard/hooks/useDashboard';
import { motion, type Easing } from 'framer-motion';
import { CurrencyDollar, Package, WarningCircle, ShoppingCart, Note, Clock, CaretRight } from '@phosphor-icons/react';
import { Skeleton } from '@/features/shared/components/Skeleton';
import { Link } from 'react-router-dom';
import { formatStoreDate } from '@/lib/store-day';

const easeOutExpo: Easing = [0.16, 1, 0.3, 1];

const fadeSlideUp = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.4, ease: easeOutExpo } },
};

const stagger = {
  animate: { transition: { staggerChildren: 0.06, delayChildren: 0.1 } },
};

interface StatCardProps {
  icon: React.ReactNode;
  label: string;
  value: string;
  accent?: 'gold' | 'green' | 'danger' | 'success' | 'default';
  to: string;
}

const StatCard = ({ icon, label, value, to, accent = 'gold' }: StatCardProps) => {
  const accentStyles = {
    gold: {
      container: 'bg-brand-dark/60 border-brand-border/20',
      icon: 'text-brand-accent/80',
      iconBg: 'bg-brand-accent/10',
      value: 'text-brand-accent',
      label: 'text-brand-muted',
    },
    green: {
      container: 'bg-brand-dark/60 border-brand-border/20',
      icon: 'text-status-success',
      iconBg: 'bg-emerald-500/10',
      value: 'text-status-success',
      label: 'text-brand-muted',
    },
    danger: {
      container: 'bg-brand-dark/60 border-brand-border/20',
      icon: 'text-status-danger',
      iconBg: 'bg-red-500/10',
      value: 'text-status-danger',
      label: 'text-brand-muted',
    },
    success: {
      container: 'bg-brand-dark/60 border-brand-border/20',
      icon: 'text-status-success',
      iconBg: 'bg-emerald-500/10',
      value: 'text-status-success',
      label: 'text-brand-muted',
    },
    default: {
      container: 'bg-brand-dark/60 border-brand-border/20',
      icon: 'text-brand-muted/60',
      iconBg: 'bg-brand-border/10',
      value: 'text-brand-light',
      label: 'text-brand-muted',
    },
  };

  const style = accentStyles[accent];

  return (
    <motion.div
      variants={fadeSlideUp}
      whileHover={{ y: -2, transition: { duration: 0.2 } }}
      className={`relative overflow-hidden rounded-2xl bg-brand-dark/60 border border-brand-border/20 p-4 md:p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-all duration-300 hover:border-brand-accent/20 hover:shadow-[0_8px_32px_-12px_rgba(6,61,57,0.15)]`}
    >
      <Link to={to} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-brand-accent">
      <div className="flex items-start justify-between mb-3">
        <div className={`w-10 h-10 rounded-xl ${style.iconBg} flex items-center justify-center`}>
          <span className={style.icon}>{icon}</span>
        </div>
        <CaretRight aria-hidden="true" size={16} className="text-brand-muted rtl:rotate-180" />
      </div>
      <p className={`text-[10px] md:text-[11px] font-semibold uppercase tracking-wider ${style.label} mb-1`}>
        {label}
      </p>
      <p className={`text-xl md:text-2xl font-bold font-mono tracking-tight ${style.value}`}>
        {value}
      </p>
      </Link>
    </motion.div>
  );
};

interface ActivityItemProps {
  icon: React.ReactNode;
  primary: string;
  secondary: string;
  status?: string;
  to: string;
  linkLabel: string;
}

const ActivityItem = ({ icon, primary, secondary, status, to, linkLabel }: ActivityItemProps) => (
  <Link to={to} aria-label={`${linkLabel}: ${primary}`} className="group flex items-center gap-3 px-4 py-3.5 hover:bg-brand-black/30 focus-visible:outline-2 focus-visible:outline-brand-accent transition-all duration-200 border-b border-brand-border/10 last:border-0">
    <div className="w-9 h-9 rounded-xl bg-brand-black/40 border border-brand-border/20 flex items-center justify-center shrink-0 transition-all duration-200 group-hover:border-brand-accent/30">
      <span className="text-brand-muted group-hover:text-brand-accent/70 transition-colors duration-200">{icon}</span>
    </div>
    <div className="flex-1 min-w-0">
      <p title={primary} className="text-sm text-brand-light font-medium truncate">{primary.slice(0, 8)}</p>
      <p className="text-xs text-brand-muted font-mono truncate">{secondary}</p>
      {status && <p className="text-xs text-brand-muted">{status}</p>}
    </div>
    <CaretRight aria-hidden="true" size={16} className="text-brand-muted rtl:rotate-180" />
  </Link>
);

export const DashboardPage = () => {
  const { t } = useTranslation();
  const { data, isLoading, error, refetch, isFetching } = useDashboard();

  useEffect(() => { document.title = `${t('nav.title')} — ${t('dashboard.title')}`; }, [t]);

  if (isLoading) {
    return (
      <div className="px-5 md:px-8 lg:px-12 pt-8 md:pt-12 pb-16 md:pb-24 max-w-[1600px] mx-auto">
        <div className="mb-8 md:mb-12">
          <Skeleton className="h-7 w-48 rounded-md mb-2" />
          <Skeleton className="h-4 w-32 rounded-md" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 mb-8 md:mb-12">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-2xl bg-brand-dark/60 border border-brand-border/20 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
              <div className="flex items-center gap-3 mb-4">
                <Skeleton className="w-10 h-10 rounded-xl" />
                <Skeleton className="h-3 w-20 rounded-md" />
              </div>
              <Skeleton className="h-8 w-28 rounded-lg mb-2" />
              <Skeleton className="h-3 w-20 rounded-md" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7">
            <Skeleton className="h-6 w-36 rounded-md mb-4" />
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-14 rounded-2xl mb-2.5" />
            ))}
          </div>
          <div className="lg:col-span-5">
            <Skeleton className="h-6 w-36 rounded-md mb-4" />
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-14 rounded-2xl mb-2.5" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="px-5 md:px-8 lg:px-12 pt-8 md:pt-12 pb-16 md:pb-24 max-w-[1600px] mx-auto">
        <div className="flex items-center justify-center py-24">
          <div role="alert" className="flex flex-col items-center gap-3">
            <div className="w-16 h-16 rounded-2xl bg-status-danger/5 border border-red-800/20 flex items-center justify-center">
              <WarningCircle size={28} weight="duotone" className="text-status-danger" />
            </div>
            <p className="text-sm text-status-danger font-medium">{t('common.error')}</p>
            <button type="button" onClick={() => void refetch()} disabled={isFetching}
              className="px-4 py-2 text-sm rounded-lg border border-brand-border text-brand-light hover:bg-brand-surface-hover disabled:opacity-40">
              {isFetching ? t('common.loading') : t('common.retry')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="px-5 md:px-8 lg:px-12 pt-8 md:pt-12 pb-16 md:pb-24 max-w-[1600px] mx-auto">
      {error && <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 text-sm text-status-warning">
        <p>{t('dashboard.staleData')}</p>
        <button type="button" onClick={() => void refetch()} disabled={isFetching} className="underline">{t('common.retry')}</button>
      </div>}
      {/* Page Header */}
      <div className="mb-8 md:mb-12">
        <h1 className="text-2xl md:text-3xl font-bold text-brand-light tracking-tight mb-2">{t('dashboard.title')}</h1>
        <p className="text-sm text-brand-muted">
          {t('dashboard.welcome', "Welcome back! Here's your business overview")}
        </p>
      </div>

      <motion.div
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 mb-8 md:mb-12"
        variants={stagger}
        initial="initial"
        animate="animate"
      >
        <motion.div variants={fadeSlideUp}>
          <StatCard
            to={`/sales?date=${formatStoreDate()}`}
            icon={<CurrencyDollar size={20} weight="duotone" />}
            label={t('dashboard.todaySalesUsd')}
            value={`$${data.todaySalesUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            accent="gold"
          />
        </motion.div>
        <motion.div variants={fadeSlideUp}>
          <StatCard
            to={`/sales?date=${formatStoreDate()}`}
            icon={<ShoppingCart size={20} weight="duotone" />}
            label={t('dashboard.todaySalesSyp')}
            value={`${data.todaySalesSyp.toLocaleString()} ${t('common.syp')}`}
            accent="green"
          />
        </motion.div>
        <motion.div variants={fadeSlideUp}>
          <StatCard
            to={`/sales?date=${formatStoreDate()}`}
            icon={<Package size={20} weight="duotone" />}
            label={t('dashboard.todayOrders')}
            value={String(data.todaySalesCount)}
            accent="default"
          />
        </motion.div>
        <motion.div variants={fadeSlideUp}>
          <StatCard
            to="/inventory?stock=low"
            icon={<WarningCircle size={20} weight="duotone" />}
            label={t('dashboard.lowStock')}
            value={String(data.lowStockCount)}
            accent={data.lowStockCount > 0 ? 'danger' : 'success'}
          />
        </motion.div>
      </motion.div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7">
          <h2 className="text-sm font-semibold text-brand-accent tracking-tight mb-4 flex items-center gap-2">
            <ShoppingCart size={15} weight="duotone" />
            {t('dashboard.recentSales')}
          </h2>
          <div className="rounded-2xl bg-brand-dark/60 border border-brand-border/20 overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            {data.recentSales.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 px-6">
                <ShoppingCart size={28} weight="thin" className="text-brand-muted mb-2" />
                <p className="text-sm text-brand-muted text-center">{t('common.noData')}</p>
              </div>
            ) : (
              data.recentSales.map((sale) => (
                <ActivityItem
                  key={sale.id}
                  to={`/sales?order=${encodeURIComponent(sale.id)}`}
                  linkLabel={t('dashboard.viewSale')}
                  icon={<Note size={16} weight="duotone" />}
                  primary={sale.id}
                  secondary={`$${sale.total_usd?.toFixed(2) ?? '0.00'}`}
                  status={t(`sales.${sale.status}`, { defaultValue: sale.status })}
                />
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-5">
          <h2 className="text-sm font-semibold text-brand-accent tracking-tight mb-4 flex items-center gap-2">
            <Package size={15} weight="duotone" />
            {t('dashboard.recentOrders')}
          </h2>
          <div className="rounded-2xl bg-brand-dark/60 border border-brand-border/20 overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            {data.recentPurchaseOrders.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 px-6">
                <Package size={28} weight="thin" className="text-brand-muted mb-2" />
                <p className="text-sm text-brand-muted text-center">{t('common.noData')}</p>
              </div>
            ) : (
              data.recentPurchaseOrders.map((po) => (
                <ActivityItem
                  key={po.id}
                  to={`/purchases/${encodeURIComponent(po.id)}`}
                  linkLabel={t('dashboard.viewPurchase')}
                  icon={<Clock size={16} weight="duotone" />}
                  primary={po.id}
                  secondary={t(`purchases.status.${po.status}`, { defaultValue: po.status })}
                />
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
