import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchSalesOrders } from '@/features/sales/services/api';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

const order = (id: string, businessDate: string) => ({
  id,
  order_date: `${businessDate}T10:00:00Z`,
  business_date: businessDate,
  total_usd: 10,
  total_syp: 10000,
  payment_method: 'cash',
  status: 'completed',
  created_at: `${businessDate}T10:00:00Z`,
});

describe('fetchSalesOrders', () => {
  beforeEach(() => rpc.mockReset());

  it('uses the date and ID cursor to fetch tied dates without duplicates', async () => {
    const first = Array.from({ length: 200 }, (_, index) => order(
      `00000000-0000-0000-0000-${String(index + 201).padStart(12, '0')}`,
      '2026-12-15',
    ));
    const second = [order('00000000-0000-0000-0000-000000000001', '2026-12-15')];
    rpc.mockResolvedValueOnce({ data: { items: first }, error: null })
      .mockResolvedValueOnce({ data: { items: second }, error: null });

    await expect(fetchSalesOrders()).resolves.toEqual([...first, ...second]);
    expect(rpc).toHaveBeenNthCalledWith(1, 'get_sales_orders_page', {
      p_cursor_date: null, p_cursor_id: null, p_page_size: 200,
    });
    expect(rpc).toHaveBeenNthCalledWith(2, 'get_sales_orders_page', {
      p_cursor_date: '2026-12-15', p_cursor_id: first[199]!.id, p_page_size: 200,
    });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('rejects malformed rows and database errors', async () => {
    rpc.mockResolvedValueOnce({ data: { items: [{ id: 'bad' }] }, error: null });
    await expect(fetchSalesOrders()).rejects.toThrow();
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'denied' } });
    await expect(fetchSalesOrders()).rejects.toThrow('denied');
  });
});
