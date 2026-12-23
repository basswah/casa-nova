import { formatStoreDate } from './store-day';

export const formatStoreDisplayDate = (value: string, language: string) => {
  const datePart = value.slice(0, 10);
  const calendarDate = new Date(`${datePart}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart) || !Number.isFinite(calendarDate.getTime())
    || calendarDate.toISOString().slice(0, 10) !== datePart) return '—';
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) return '—';
  const day = value.length === 10 ? datePart : formatStoreDate(instant);
  return new Intl.DateTimeFormat(language || 'en', {
    calendar: 'gregory', timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric',
  }).format(new Date(`${day}T12:00:00Z`));
};
