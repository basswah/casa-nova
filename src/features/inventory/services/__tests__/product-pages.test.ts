import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchProductCatalog, fetchProductNames } from '../product-pages';

const mock = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], calls: 0 }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => {
      let active = false;
      let inStock = false;
      let cursor = '';
      let nullGroup = false;
      let limit = 0;
      const query = {
        select: () => query,
        is: (field: string) => { if (field === 'created_at') nullGroup = true; else active = true; return query; },
        gt: () => { inStock = true; return query; },
        lt: (_field: string, value: string) => { cursor = `id.lt.${value}`; return query; },
        order: () => query,
        or: (value: string) => { cursor = value; return query; },
        limit: (value: number) => { limit = value; return query; },
        then: (resolve: (value: unknown) => void) => {
          mock.calls++;
          const rows = [...mock.rows].filter(row => (!active || !row.archived_at) && (!inStock || Number(row.quantity) > 0)
            && (!nullGroup || row.created_at === null))
            .sort((a, b) => Number(a.created_at === null) - Number(b.created_at === null)
              || String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)));
          const match = cursor.match(/id\.lt\.([^)]*)/);
          const start = match ? rows.findIndex(row => row.id === match[1]) + 1 : 0;
          resolve({ data: rows.slice(start, start + limit), error: null });
        },
      };
      return query;
    },
    rpc: (_name: string, args: { p_product_ids: string[] }) => Promise.resolve({
      data: mock.rows.filter(row => args.p_product_ids.includes(String(row.id))).reverse(), error: null,
    }),
  },
}));

describe('product catalog pagination', () => {
  beforeEach(() => {
    mock.calls = 0;
    mock.rows = Array.from({ length: 1003 }, (_, i) => ({
      id: String(i).padStart(5, '0'), name: `Product ${i}`, sku: null,
      created_at: '2026-12-01T00:00:00+00:00', quantity: i === 1002 ? 0 : 1,
      archived_at: i === 1001 ? '2026-12-02' : null,
      price_usd: 2, price_syp: 2000, cost_usd: 1, cost_syp: 1000, is_consignment: false,
    }));
  });
  it('loads all 1001 sellable products with tied dates and excludes archived products', async () => {
    const rows = await fetchProductCatalog('pos');
    expect(rows).toHaveLength(1001);
    expect(new Set(rows.map(row => row.id)).size).toBe(1001);
    expect(rows[0].id).toBe('01000');
    expect(mock.calls).toBe(3);
  });
  it('loads manager details in cursor order, including archived products', async () => {
    const rows = await fetchProductCatalog('manager');
    expect(rows).toHaveLength(1003);
    expect(rows[0].id).toBe('01002');
    expect(rows.at(-1)?.id).toBe('00000');
  });
  it('continues through products with missing creation dates', async () => {
    mock.rows.slice(0, 501).forEach(row => { row.created_at = null; });
    const rows = await fetchProductCatalog('manager');
    expect(rows).toHaveLength(1003);
    expect(new Set(rows.map(row => row.id)).size).toBe(1003);
    expect(rows.at(-1)?.created_at).toBeNull();
  });
  it('accepts a category with a nullable creation date', async () => {
    mock.rows[0].category = { id: 'category', name: 'Category', created_at: null };
    const rows = await fetchProductCatalog('manager');
    expect(rows.find(row => row.id === '00000')?.category?.created_at).toBeNull();
  });
  it('loads names for archived and zero-stock products as well', async () => {
    const names = await fetchProductNames();
    expect(names).toHaveLength(1003);
    expect(names.at(-1)).toMatchObject({ id: '00000', name: 'Product 0' });
  });
});
