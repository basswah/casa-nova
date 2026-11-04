import { useAppStore } from '@/store/rootStore';

export const useAuth = () => {
  const user = useAppStore((s) => s.user);
  const loading = useAppStore((s) => s.loading);
  const signOut = useAppStore((s) => s.signOut);

  return { user, loading, signOut };
};
