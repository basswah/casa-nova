import type { DateRange } from '@/types/reports';

const isCalendarDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T12:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export const isReportDateRange = (range: DateRange): boolean =>
  isCalendarDate(range.start) && isCalendarDate(range.end) && range.start <= range.end;
