import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { toArray, withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { productNameSchema } from '@/types/schemas';
import type { ProductName } from '@/types/inventory';

export const useProductNames = () => useQuery({
  queryKey: ['product-names'],
  queryFn: async (): Promise<ProductName[]> => {
    const { data, error } = await withTimeout(
      supabase.from('products').select('id, name'),
      DEFAULT_TIMEOUT_MS,
      'Fetch product names',
    );
    if (error) throw new Error(error.message);
    return toArray(data, productNameSchema) as ProductName[];
  },
});
