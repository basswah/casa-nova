import { useQuery } from '@tanstack/react-query';
import { fetchProductNames } from '../services/product-pages';
import type { ProductName } from '@/types/inventory';

export const useProductNames = () => useQuery({
  queryKey: ['product-names'],
  queryFn: (): Promise<ProductName[]> => fetchProductNames(),
});
