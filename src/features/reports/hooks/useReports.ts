import { useQuery } from '@tanstack/react-query';
import { fetchAvailableMonths, fetchSalesReport } from '@/features/reports/services/api';
import type { DateRange } from '@/types/reports';

export const reportQueryKeys = {
  all: ['reports'] as const,
  range: (range: DateRange, limit = 10) => ['reports', range.start, range.end, limit] as const,
  availableMonths: ['reports', 'available-months'] as const,
};

export const useSalesReport = (range: DateRange, limit = 10) => useQuery({
  queryKey: reportQueryKeys.range(range, limit),
  queryFn: () => fetchSalesReport(range.start, range.end, limit),
});

export const useAvailableMonths = () => useQuery({
  queryKey: reportQueryKeys.availableMonths,
  queryFn: fetchAvailableMonths,
  staleTime: 60_000,
});
