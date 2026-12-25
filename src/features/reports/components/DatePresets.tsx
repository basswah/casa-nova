import { Dialog } from '@/features/shared/components/Dialog';
import { useState, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, type Variants } from 'framer-motion';
import { CalendarDots, CaretDown, ArrowRight, X, Check } from '@phosphor-icons/react';
import { useAvailableMonths } from '@/features/reports/hooks/useReports';
import type { DateRange } from '@/types/reports';
import { isReportDateRange } from '@/features/reports/services/date-range';
import { addCalendarDays, formatStoreDate } from '@/lib/store-day';
import { QueryErrorState } from '@/features/shared/components/QueryErrorState';

interface DatePresetsProps {
  value: DateRange;
  onChange: (range: DateRange) => void;
}

const today = () => formatStoreDate();

const thisWeek = () => {
  const end = today();
  const day = new Date(`${end}T12:00:00.000Z`).getUTCDay();
  return { start: addCalendarDays(end, -day), end };
};

const thisMonth = () => {
  const end = today();
  return { start: `${end.slice(0, 7)}-01`, end };
};

const fullYear = (y = Number(today().slice(0, 4))) => {
  return { start: `${y}-01-01`, end: `${y}-12-31` };
};

const monthRange = (y: number, m: number) => {
  const start = `${y}-${String(m + 1).padStart(2, '0')}-01`;
  const endDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return { start, end: `${y}-${String(m + 1).padStart(2, '0')}-${String(endDay).padStart(2, '0')}` };
};

const MONTHS_KEYS = [
  'reports.january', 'reports.february', 'reports.march', 'reports.april',
  'reports.may', 'reports.june', 'reports.july', 'reports.august',
  'reports.september', 'reports.october', 'reports.november', 'reports.december',
];

const staggerItem: Variants = {
  hidden: { opacity: 0, y: 6 },
  visible: (i: number) => ({
    opacity: 1, y: 0,
    transition: { delay: i * 0.03, duration: 0.25, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] },
  }),
};

export const DatePresets = ({ value, onChange }: DatePresetsProps) => {
  const { t } = useTranslation();
  const [showPicker, setShowPicker] = useState(false);
  const [pickerMode, setPickerMode] = useState<'month' | 'year' | 'range'>('range');
  const [customRange, setCustomRange] = useState(value);
  const { data: availableMonths = [], error, refetch } = useAvailableMonths();

  const currentYear = Number(today().slice(0, 4));
  const curMonth = Number(today().slice(5, 7)) - 1;

  const availableYears = useMemo(() => {
    const s = new Set<number>();
    s.add(currentYear);
    for (const m of availableMonths) s.add(m.year);
    return Array.from(s).sort((a, b) => b - a);
  }, [availableMonths, currentYear]);

  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [selectedMonth, setSelectedMonth] = useState(curMonth);
  const availMonthsForYear = useMemo(
    () => availableMonths.filter((m) => m.year === selectedYear).map((m) => m.month - 1),
    [availableMonths, selectedYear]
  );

  const hasSelection = pickerMode === 'month' ? availMonthsForYear.includes(selectedMonth) : pickerMode === 'range' ? isReportDateRange(customRange) : true;

  const close = useCallback(() => setShowPicker(false), []);

  const handleApply = useCallback(() => {
    if (pickerMode === 'range') {
      if (!isReportDateRange(customRange)) return;
      onChange(customRange);
    } else if (pickerMode === 'month') {
      if (!availMonthsForYear.includes(selectedMonth)) return;
      onChange(monthRange(selectedYear, selectedMonth));
    } else {
      onChange(fullYear(selectedYear));
    }
    close();
  }, [pickerMode, customRange, availMonthsForYear, selectedMonth, selectedYear, onChange, close]);

  const handleYearClick = useCallback((y: number) => {
    setSelectedYear(y);
    const months = availableMonths.filter(m => m.year === y).map(m => m.month - 1);
    setSelectedMonth(months.includes(curMonth) ? curMonth : (months[0] ?? curMonth));
  }, [availableMonths, curMonth]);

  const handleMonthClick = useCallback((m: number) => {
    setSelectedMonth(m);
  }, []);

  const quickPresets = [
    { label: t('reports.today', 'Today'), get: () => ({ start: today(), end: today() }) },
    { label: t('reports.thisWeek', 'This Week'), get: thisWeek },
    { label: t('reports.thisMonth', 'This Month'), get: thisMonth },
    { label: t('reports.fullYear', 'Full Year'), get: () => fullYear() },
  ];

  const isActive = (p: DateRange) => value.start === p.start && value.end === p.end;

  const quickPresetRange = (preset: (typeof quickPresets)[number]) => {
    const r = preset.get();
    return { range: r, active: isActive(r) };
  };

  const pickerContent = (
    <>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[var(--clr-accent)]/10 border border-[var(--clr-accent)]/15 flex items-center justify-center">
            <CalendarDots size={14} weight="duotone" className="text-brand-accent" />
          </div>
          <span
            className="text-sm font-semibold text-brand-light tracking-tight"
          >
            {t('reports.selectPeriod', 'Select Period')}
          </span>
        </div>
        <button
          onClick={close}
          className="w-10 h-10 rounded-xl flex items-center justify-center text-brand-muted hover:text-brand-light/80 hover:bg-brand-border/10 active:scale-90 transition-all duration-150"
          aria-label={t('reports.close', 'Close')}
        >
          <X size={16} weight="bold" />
        </button>
      </div>

      {/* Mode tabs */}
      <div className="flex gap-1 p-1 bg-brand-black/40 rounded-xl mb-6">
        <button
          aria-pressed={pickerMode === 'month'}
          onClick={() => setPickerMode('month')}
          className={`flex-1 h-11 text-xs font-semibold rounded-lg transition-all duration-200 active:scale-[0.97] ${
            pickerMode === 'month'
              ? 'bg-[var(--clr-accent)]/15 text-brand-accent shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'
              : 'text-brand-muted hover:text-brand-light/70 hover:bg-brand-border/8'
          }`}
        >
          {t('reports.byMonth', 'By Month')}
        </button>
        <button
          aria-pressed={pickerMode === 'year'}
          onClick={() => setPickerMode('year')}
          className={`flex-1 h-11 text-xs font-semibold rounded-lg transition-all duration-200 active:scale-[0.97] ${
            pickerMode === 'year'
              ? 'bg-[var(--clr-accent)]/15 text-brand-accent shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'
              : 'text-brand-muted hover:text-brand-light/70 hover:bg-brand-border/8'
          }`}
        >
          {t('reports.byYear', 'By Year')}
        </button>
        <button type="button" aria-pressed={pickerMode === 'range'} onClick={() => setPickerMode('range')}
          className={`flex-1 h-11 text-xs font-semibold rounded-lg ${pickerMode === 'range' ? 'bg-brand-accent/15 text-brand-accent' : 'text-brand-muted'}`}>
          {t('reports.customRange', 'Custom')}
        </button>
      </div>

      {pickerMode === 'range' && <div className="space-y-3 mb-6">
        <label className="block text-xs text-brand-muted">{t('reports.startDate', 'Start date')}
          <input type="date" value={customRange.start} onChange={e => setCustomRange({ ...customRange, start: e.target.value })} className="block w-full mt-1 rounded-lg bg-brand-black/40 p-3 text-brand-light" />
        </label>
        <label className="block text-xs text-brand-muted">{t('reports.endDate', 'End date')}
          <input type="date" min={customRange.start} value={customRange.end} onChange={e => setCustomRange({ ...customRange, end: e.target.value })} className="block w-full mt-1 rounded-lg bg-brand-black/40 p-3 text-brand-light" />
        </label>
        {!hasSelection && <p role="alert" className="text-xs text-status-warning">{t('reports.invalidRange', 'Choose valid dates in chronological order.')}</p>}
      </div>}
      {/* Year selector */}
      {pickerMode !== 'range' && <div className="mb-6">
        <label className="block text-[10px] font-semibold text-brand-muted uppercase tracking-wider mb-3 px-0.5">
          {t('reports.year', 'Year')}
        </label>
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none snap-x snap-mandatory -mx-2 px-2">
          {availableYears.map((y, i) => (
            <motion.button
              key={y}
              custom={i}
              variants={staggerItem}
              initial="hidden"
              animate="visible"
              onClick={() => handleYearClick(y)}
              aria-pressed={selectedYear === y}
              className={`snap-start shrink-0 h-11 px-5 text-xs font-mono font-semibold rounded-xl transition-all duration-200 active:scale-95 ${
                selectedYear === y
                  ? 'bg-[var(--clr-accent)]/15 text-brand-accent border border-[var(--clr-accent)]/25 shadow-[0_0_12px_-4px_rgba(6,61,57,0.2)]'
                  : 'text-brand-muted/60 hover:text-brand-light/80 hover:bg-brand-border/10 border border-transparent'
              }`}
            >
              {y}
            </motion.button>
          ))}
        </div>
      </div>}

      {/* Month grid */}
      {pickerMode === 'month' && (
        <div className="mb-6">
          <label className="block text-[10px] font-semibold text-brand-muted uppercase tracking-wider mb-3 px-0.5">
            {t('reports.month', 'Month')}
          </label>
          <div className="grid grid-cols-3 gap-2">
            {MONTHS_KEYS.map((key, i) => {
              const hasData = availMonthsForYear.includes(i);
              const sel = selectedMonth === i;
              return (
                <motion.button
                  key={i}
                  custom={i}
                  variants={staggerItem}
                  initial="hidden"
                  animate="visible"
                  onClick={() => { if (hasData) handleMonthClick(i); }}
                  disabled={!hasData}
                  aria-pressed={sel && hasData}
                  className={`h-12 text-xs font-semibold rounded-xl transition-all duration-200 active:scale-[0.96] flex items-center justify-center gap-1.5 ${
                    sel && hasData
                      ? 'bg-[var(--clr-accent)]/15 text-brand-accent border border-[var(--clr-accent)]/25 shadow-[0_0_12px_-4px_rgba(6,61,57,0.2)]'
                      : hasData
                        ? 'text-brand-muted/70 hover:text-brand-light/80 hover:bg-brand-border/10 border border-transparent cursor-pointer hover:border-brand-border/15'
                        : 'text-brand-muted border border-transparent cursor-not-allowed'
                  }`}
                >
                  {sel && hasData && <Check size={11} weight="bold" className="text-brand-accent" />}
                  {t(key)}
                </motion.button>
              );
            })}
          </div>
        </div>
      )}

      {/* Empty state */}
      {pickerMode === 'month' && error && <QueryErrorState onRetry={() => void refetch()} />}
      {pickerMode === 'month' && !error && availMonthsForYear.length === 0 && (
        <div className="text-center py-6 mb-2 rounded-xl bg-brand-black/20 border border-brand-border/10">
          <CalendarDots size={20} weight="duotone" className="text-brand-muted mx-auto mb-2" />
          <p className="text-xs text-brand-muted">
            {t('reports.noSalesInYear', 'No sales data for this year')}
          </p>
        </div>
      )}

      {/* Apply button */}
      <button
        onClick={handleApply}
        disabled={!hasSelection}
        className="w-full h-12 bg-[var(--clr-accent)] text-brand-on-accent font-semibold rounded-xl text-sm flex items-center justify-center gap-2 hover:shadow-[0_0_24px_-4px_rgba(6,61,57,0.35)] active:scale-[0.97] transition-all duration-200 disabled:opacity-30 disabled:cursor-not-allowed disabled:active:scale-100 disabled:hover:shadow-none"
      >
        {pickerMode === 'month'
          ? `${t('reports.viewMonth', 'View')} — ${t(MONTHS_KEYS[selectedMonth])} ${selectedYear}`
          : pickerMode === 'year' ? `${t('reports.viewYear', 'View Year')} — ${selectedYear}` : t('reports.apply', 'Apply')
        }
        <ArrowRight size={15} weight="bold" />
      </button>
    </>
  );

  return (
    <div className="relative min-w-0">
      {/* Trigger bar */}
      <div className="inline-flex max-w-full flex-wrap items-center gap-1 p-1 rounded-2xl border border-brand-border/25 shadow-[0_2px_8px_-2px_rgba(0,0,0,0.2)]" style={{ backgroundColor: "var(--clr-surface)" }}>
        <div className="w-8 h-8 rounded-lg flex items-center justify-center mx-1 shrink-0">
          <CalendarDots size={14} weight="duotone" className="text-brand-muted" />
        </div>
        {quickPresets.map((preset) => {
          const { range, active } = quickPresetRange(preset);
          return (
            <button
              key={preset.label}
              aria-pressed={active}
              onClick={() => onChange(range)}
              className={`relative h-10 px-3 sm:px-4 text-xs font-semibold rounded-xl transition-all duration-200 active:scale-95 ${
                active
                  ? 'bg-[var(--clr-accent)]/15 text-brand-accent border border-[var(--clr-accent)]/20 shadow-[0_0_8px_-2px_rgba(6,61,57,0.15)]'
                  : 'text-brand-muted/60 hover:text-brand-light/80 hover:bg-brand-border/10 border border-transparent'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
        <button
          onClick={() => {
            if (!showPicker) {
              setCustomRange(value);
              setSelectedYear(Number(value.start.slice(0, 4)));
              setSelectedMonth(Number(value.start.slice(5, 7)) - 1);
              setPickerMode('range');
            }
            setShowPicker(!showPicker);
          }}
          aria-expanded={showPicker}
          className={`h-10 px-3 sm:px-4 text-xs font-semibold rounded-xl transition-all duration-200 flex items-center gap-1.5 active:scale-95 ${
            showPicker
              ? 'bg-[var(--clr-accent)]/15 text-brand-accent border border-[var(--clr-accent)]/20 shadow-[0_0_8px_-2px_rgba(6,61,57,0.15)]'
              : 'text-brand-muted/60 hover:text-brand-light/80 hover:bg-brand-border/10 border border-transparent'
          }`}
        >
          {t('reports.customRange', 'Custom')}
          <CaretDown size={12} weight="bold" className={`transition-transform duration-200 ${showPicker ? 'rotate-180' : ''}`} />
        </button>
      </div>

      <p className="mt-2 text-xs text-brand-muted" aria-live="polite"><bdi>{value.start} – {value.end}</bdi></p>
      <Dialog open={showPicker} label={t('reports.selectPeriod', 'Select Period')} onClose={close}>
        <div className="w-full max-w-[340px] max-h-[88dvh] overflow-y-auto rounded-2xl border border-brand-border bg-brand-dark p-6 shadow-[var(--shadow-floating)]">
          {pickerContent}
        </div>
      </Dialog>
    </div>
  );
};
