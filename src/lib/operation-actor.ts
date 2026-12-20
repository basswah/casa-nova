import { useAppStore } from '@/store/rootStore';

export const getOperationActor = (): string | null => useAppStore.getState().user?.id ?? null;
