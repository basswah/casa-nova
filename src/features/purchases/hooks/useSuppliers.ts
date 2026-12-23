import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { toArray, toSingle, withTimeout, DEFAULT_TIMEOUT_MS, HEAVY_TIMEOUT_MS } from '@/lib/supabase-utils';
import { supplierSchema } from '@/types/schemas';
import type { Supplier } from '@/types/purchases';
import { fetchAllKeysetPages } from '@/lib/keyset-pagination';

export class SupplierInUseError extends Error {}

export const createSupplierWithId = async (payload: { id: string; name: string; contact_info?: string | null }) => {
  const { data, error } = await withTimeout(
    supabase.from('suppliers').upsert(payload, { onConflict: 'id', ignoreDuplicates: true }).select(),
    HEAVY_TIMEOUT_MS, 'Create supplier',
  );
  if (error) throw new Error(error.message);
  if (data?.length) return toSingle(data[0], supplierSchema);
  const existing = await withTimeout(supabase.from('suppliers').select('*').eq('id', payload.id).single());
  if (existing.error) throw new Error(existing.error.message);
  const row = toSingle(existing.data, supplierSchema);
  if (row.name !== payload.name || (row.contact_info ?? null) !== (payload.contact_info ?? null)) {
    throw new Error('Supplier creation conflicts with an earlier attempt');
  }
  return row;
};

export const useSuppliers = () => {
  return useQuery({
    queryKey: ['suppliers'],
    queryFn: async () => {
      return fetchAllKeysetPages(async (cursor, size) => {
        let query = supabase.from('suppliers').select('*')
          .order('created_at', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(size);
        if (cursor?.date === '') query = query.is('created_at', null).lt('id', cursor.id);
        else if (cursor) query = query.or(`created_at.lt.${cursor.date},and(created_at.eq.${cursor.date},id.lt.${cursor.id}),created_at.is.null`);
        const { data, error } = await withTimeout(query, DEFAULT_TIMEOUT_MS, 'Fetch suppliers');
        if (error) throw new Error(error.message);
        return toArray(data, supplierSchema) as Supplier[];
      }, row => row.created_at ?? '', 500);
    },
  });
};

export const useCreateSupplier = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createSupplierWithId,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['suppliers'] }),
  });
};

export const useUpdateSupplier = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...payload }: { id: string; name: string; contact_info?: string | null }) => {
      const { data, error } = await withTimeout(
        supabase.from('suppliers').update(payload).eq('id', id).select().single(),
        HEAVY_TIMEOUT_MS,
        'Update supplier',
      );
      if (error) throw new Error(error.message);
      return toSingle(data, supplierSchema);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['suppliers'] }),
  });
};

export const useDeleteSupplier = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await withTimeout(
        supabase.from('suppliers').delete().eq('id', id),
        HEAVY_TIMEOUT_MS,
        'Delete supplier',
      );
      if (error?.code === '23503') throw new SupplierInUseError();
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['suppliers'] }),
  });
};
