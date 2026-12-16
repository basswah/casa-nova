import { supabase } from '@/lib/supabase';
import { withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { parseSalesReportPayload } from '@/features/reports/services/report-result';
import type { SalesReportResult } from '@/features/reports/services/report-result';

export const fetchSalesReport = async (start: string, end: string, limit = 10): Promise<SalesReportResult> => {
  const { data, error } = await withTimeout(
    supabase.rpc('get_sales_report', { p_start_date: start, p_end_date: end, p_top_limit: limit }),
    DEFAULT_TIMEOUT_MS,
    'Sales report',
  );
  if (error) throw new Error(error.message);
  return parseSalesReportPayload(data);
};

export interface AvailableMonth {
  year: number;
  month: number;
}

export const fetchAvailableMonths = async (): Promise<AvailableMonth[]> => {
  const { data, error } = await withTimeout(
    supabase.rpc('get_available_report_months'),
    DEFAULT_TIMEOUT_MS,
    'Available report months',
  );
  if (error) throw new Error(error.message);
  if (!Array.isArray(data)) throw new Error('Invalid available report months response');
  return data.map(value => {
    if (!value || typeof value !== 'object' || !('year' in value) || !('month' in value)) {
      throw new Error('Invalid available report month');
    }
    const { year, month } = value as { year: unknown; month: unknown };
    if (!Number.isInteger(year) || !Number.isInteger(month) || (month as number) < 1 || (month as number) > 12) {
      throw new Error('Invalid available report month');
    }
    return { year: year as number, month: month as number };
  });
};
