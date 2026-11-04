import { useQuery } from '@tanstack/react-query';
import { fetchDashboardData } from '@/features/dashboard/services/api';

export const useDashboard = () => useQuery({
  queryKey: ['dashboard'],
  queryFn: fetchDashboardData,
  refetchInterval: 60_000,
  refetchOnWindowFocus: true,
});
