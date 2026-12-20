import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { DEFAULT_TIMEOUT_MS, toArray, withTimeout } from '@/lib/supabase-utils';
import { fetchAllKeysetPages } from '@/lib/keyset-pagination';
import { posProductSchema, productNameSchema, productSchema } from '@/types/schemas';

const pageProductSchema = posProductSchema.extend({ created_at: z.string().min(1).nullable() });
type PageProduct = z.output<typeof pageProductSchema>;
type ManagerProduct = z.output<typeof productSchema> & { created_at: string | null };

export function fetchProductCatalog(mode: 'pos'): Promise<PageProduct[]>;
export function fetchProductCatalog(mode: 'manager'): Promise<ManagerProduct[]>;
export async function fetchProductCatalog(mode: 'pos' | 'manager') {
  const fetchPage = async (cursor: { date: string; id: string } | null, size: number) => {
    let query = supabase.from('products')
      .select('id, name, sku, image_url, price_usd, price_syp, quantity, is_consignment, created_at')
      .order('created_at', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(size);
    if (mode === 'pos') query = query.is('archived_at', null).gt('quantity', 0);
    if (cursor?.date === '') query = query.is('created_at', null).lt('id', cursor.id);
    else if (cursor) query = query.or(`created_at.lt.${cursor.date},and(created_at.eq.${cursor.date},id.lt.${cursor.id}),created_at.is.null`);
    const { data, error } = await withTimeout(query, DEFAULT_TIMEOUT_MS, 'Fetch product page');
    if (error) throw new Error(error.message);
    return toArray(data, pageProductSchema);
  };
  if (mode === 'pos') return fetchAllKeysetPages(fetchPage, row => row.created_at ?? '', 500);

  const fetchManagerPage = async (cursor: { date: string; id: string } | null, size: number): Promise<ManagerProduct[]> => {
    const page = await fetchPage(cursor, size);
    if (!page.length) return [];
    const { data, error } = await withTimeout(
      supabase.rpc('manager_product_data', { p_product_ids: page.map(row => row.id) }),
      DEFAULT_TIMEOUT_MS, 'Fetch product details',
    );
    if (error) throw new Error(error.message);
    const details = productSchema.array().parse(data);
    const byId = new Map(details.map(row => [row.id, row]));
    if (byId.size !== page.length) throw new Error('Product catalog changed while loading. Please retry.');
    return page.map(row => {
      const detail = byId.get(row.id);
      if (!detail) throw new Error('Product catalog changed while loading. Please retry.');
      return { ...detail, created_at: row.created_at };
    });
  };
  return fetchAllKeysetPages(fetchManagerPage, row => row.created_at ?? '', 500);
}

export const fetchProductNames = () => fetchAllKeysetPages(async (cursor, size) => {
  let query = supabase.from('products').select('id,name,created_at')
    .order('created_at', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(size);
  if (cursor?.date === '') query = query.is('created_at', null).lt('id', cursor.id);
  else if (cursor) query = query.or(`created_at.lt.${cursor.date},and(created_at.eq.${cursor.date},id.lt.${cursor.id}),created_at.is.null`);
  const { data, error } = await withTimeout(query, DEFAULT_TIMEOUT_MS, 'Fetch product names');
  if (error) throw new Error(error.message);
  return productNameSchema.extend({ created_at: z.string().nullable() }).array().parse(data);
}, row => row.created_at ?? '', 500).then(rows => rows.map(({ id, name }) => ({ id, name })));
