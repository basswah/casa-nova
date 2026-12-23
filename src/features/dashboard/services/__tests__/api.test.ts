import { describe, expect, it, vi } from 'vitest';
import { dailySaleSchema, fetchDashboardData } from '../api';

const mocks = vi.hoisted(() => ({ calls: [] as { table: string; filters: string[] }[] }));
vi.mock('@/lib/supabase', () => ({
  supabase: { from: (table: string) => {
    const call = { table, filters: [] as string[] };
    mocks.calls.push(call);
    const query = {
      select: () => query,
      eq: () => query,
      is: (column: string) => { call.filters.push(column); return query; },
      lte: () => query, order: () => query, range: () => query, limit: () => query,
      then: (resolve: (value: unknown) => void) => resolve({ data: [], count: 0, error: null }),
    };
    return query;
  } },
}));

describe('dashboard active inventory', () => {
  it.each([null, '', ' ', 'invalid'])('rejects missing or invalid sales totals %j', value => {
    expect(dailySaleSchema.safeParse({ id: 'sale', total_usd: value, total_syp: 100 }).success).toBe(false);
  });
  it('excludes archived products from both stock counts', async () => {
    mocks.calls.length = 0;
    await fetchDashboardData();
    const products = mocks.calls.filter(call => call.table === 'products');
    expect(products).toHaveLength(2);
    expect(products.every(call => call.filters.includes('archived_at'))).toBe(true);
  });
});
