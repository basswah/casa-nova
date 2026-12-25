import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { adminApi } from '@/lib/admin-api';
import { withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import type { Profile } from '@/types/user-management';
import { useAppStore } from '@/store/rootStore';

export const useUsers = () => {
  const query = useInfiniteQuery({
    queryKey: ['admin', 'users'],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => adminApi.listUsersPage(pageParam),
    getNextPageParam: page => page.nextPage ?? undefined,
  });

  return {
    users: query.data?.pages.flatMap(page => page.users) ?? [],
    loading: query.isLoading,
    error: query.isError && !query.data ? 'users.loadError' : null,
    refresh: () => query.refetch(),
    hasNextPage: query.hasNextPage,
    loadingMore: query.isFetchingNextPage,
    loadMoreError: query.isFetchNextPageError,
    loadMore: () => query.fetchNextPage(),
  };
};

export const useProfile = () => {
  const userId = useAppStore((s) => s.user?.id);
  const authLoading = useAppStore((s) => s.loading);
  const query = useQuery<Profile | null>({
    queryKey: ['profile', userId],
    enabled: Boolean(userId) && !authLoading,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      if (!userId) return null;

      const { data, error } = await withTimeout(
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        DEFAULT_TIMEOUT_MS,
        'Fetch profile',
      );
      // PGRST116 (no rows) is expected for brand-new users; treat as null, not an error.
      if (error && error.code !== 'PGRST116') throw new Error(error.message);
      return (data as Profile | null) ?? null;
    },
  });

  return {
    profile: query.data ?? null,
    loading: query.isLoading,
    error: query.error,
    refresh: query.refetch,
  };
};
