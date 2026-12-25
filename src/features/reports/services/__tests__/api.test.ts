import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchSalesReport } from '@/features/reports/services/api';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

const payload = {
  sales_summary: { total_sales_usd: 100, total_sales_syp: 100000, transaction_count: 4 },
  profit_summary: { profit_usd: 25, cost_coverage_ratio: 0.8, profit_syp: 10000, syp_coverage_ratio: 0.8 }, return_activity: { line_count: 0, unknown_count: 0, refund_usd: null, refund_syp: null },
  top_products: [],
};

describe('fetchSalesReport', () => {
  beforeEach(() => rpc.mockReset());

  it('uses one aggregate RPC for a report range and validates its response', async () => {
    rpc.mockResolvedValue({ data: payload, error: null });

    await expect(fetchSalesReport('2026-12-01', '2026-12-14', 12)).resolves.toEqual({
      salesSummary: { totalSalesUsd: 100, totalSalesSyp: 100000, transactionCount: 4 },
      profitSummary: { profitUsd: 25, profitSyp: 10000, sypCoverageRatio: 0.8, costCoverageRatio: 0.8 },
      returnActivity: { lineCount: 0, unknownCount: 0, refundUsd: null, refundSyp: null },
      topProducts: [],
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('get_sales_report', {
      p_start_date: '2026-12-01', p_end_date: '2026-12-14', p_top_limit: 12,
    });
  });

  it('rejects database and malformed-response errors', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'permission denied' } });
    await expect(fetchSalesReport('2026-12-01', '2026-12-14')).rejects.toThrow('permission denied');

    rpc.mockResolvedValueOnce({ data: { ...payload, profit_summary: { profit_usd: 25 } }, error: null });
    await expect(fetchSalesReport('2026-12-01', '2026-12-14')).rejects.toThrow();
  });
});
