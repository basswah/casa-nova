import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchDashboardData } from '@/features/dashboard/services/api';

const db = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: db }));

describe('dashboard data', () => {
  let sales: Array<Record<string, string | number>>;
  let products: Array<Record<string, string | number>>;
  let failedTable: string | undefined;
  let midnight: Date;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 4, 22, 30));
    midnight = new Date(2026, 10, 4);
    failedTable = undefined;
    sales = [];
    products = [];
    db.from.mockImplementation((table: string) => {
      let rows = [...(table === 'sales_orders' ? sales : table === 'products' ? products : [])];
      let head = false;
      let from = 0;
      let to = 99;
      const query = {
        select: (_columns: string, options?: { head?: boolean }) => {
          head = options?.head ?? false;
          return query;
        },
        eq: (column: string, value: string) => {
          rows = rows.filter(row => row[column] === value);
          return query;
        },
        gte: (column: string, value: string) => {
          rows = rows.filter(row => String(row[column]) >= value);
          return query;
        },
        lt: (column: string, value: string) => {
          rows = rows.filter(row => String(row[column]) < value);
          return query;
        },
        lte: (column: string, value: number) => {
          rows = rows.filter(row => Number(row[column]) <= value);
          return query;
        },
        order: () => query,
        limit: (limit: number) => { to = limit - 1; return query; },
        range: (start: number, end: number) => { from = start; to = end; return query; },
        then: (resolve: (value: unknown) => unknown) => Promise.resolve({
          data: head ? null : rows.slice(from, Math.min(to + 1, from + 100)),
          count: rows.length,
          error: failedTable === table ? { message: 'Database unavailable' } : null,
        }).then(resolve),
      };
      return query;
    });
  });

  afterEach(() => { vi.useRealTimers(); });

  const sale = (id: string, createdAt = new Date(midnight.getTime() + 60_000), status = 'completed') => ({
    id, created_at: createdAt.toISOString(), order_date: '2026-11-03',
    total_usd: 2, total_syp: 20_000, status, payment_method: 'cash',
  });

  it('includes every daily sale even when the server caps each response', async () => {
    sales = Array.from({ length: 1105 }, (_, index) => sale(String(index)));
    const result = await fetchDashboardData();
    expect(result.todaySalesCount).toBe(1105);
    expect(result.todaySalesUsd).toBe(2210);
    expect(result.todaySalesSyp).toBe(22_100_000);
  });

  it('counts all low-stock products without relying on the response row limit', async () => {
    products = Array.from({ length: 1105 }, (_, id) => ({ id, quantity: 0 }));
    products.push({ id: 9999, quantity: 100 });
    const result = await fetchDashboardData();
    expect(result.lowStockCount).toBe(1105);
    expect(result.totalProducts).toBe(1106);
  });

  it('uses the local day boundaries and excludes cancelled sales', async () => {
    const tomorrow = new Date(midnight);
    tomorrow.setDate(tomorrow.getDate() + 1);
    sales = [
      sale('midnight', midnight),
      sale('last-millisecond', new Date(tomorrow.getTime() - 1)),
      sale('yesterday', new Date(midnight.getTime() - 1)),
      sale('tomorrow', tomorrow),
      sale('cancelled', midnight, 'cancelled'),
    ];
    const result = await fetchDashboardData();
    expect(result.todaySalesCount).toBe(2);
    expect(result.todaySalesUsd).toBe(4);
  });

  it('returns zero totals for an empty store', async () => {
    expect(await fetchDashboardData()).toEqual({
      todaySalesUsd: 0, todaySalesSyp: 0, todaySalesCount: 0,
      totalProducts: 0, lowStockCount: 0, recentSales: [], recentPurchaseOrders: [],
    });
  });

  it('reports query failures instead of displaying incomplete figures', async () => {
    failedTable = 'products';
    await expect(fetchDashboardData()).rejects.toThrow('Database unavailable');
  });
});
