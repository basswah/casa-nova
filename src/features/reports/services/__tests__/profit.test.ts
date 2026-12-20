import { describe, expect, it } from 'vitest';
import { summarizeSnapshotProfit } from '@/features/reports/services/profit';

describe('summarizeSnapshotProfit', () => {
  it('uses the cost captured at sale time instead of a current catalog cost', () => {
    expect(summarizeSnapshotProfit([
      { quantity: 2, unit_price_usd: 15, unit_cost_usd_snapshot: 10, snapshot_source: 'sale_transaction' },
    ])).toEqual({ profitUsd: 10, coveredQuantity: 2, totalQuantity: 2 });
  });

  it('keeps unknown legacy cost out of profit and reports its coverage gap', () => {
    expect(summarizeSnapshotProfit([
      { quantity: 1, unit_price_usd: 20, unit_cost_usd_snapshot: null, snapshot_source: 'legacy_unknown' },
      { quantity: 3, unit_price_usd: 15, unit_cost_usd_snapshot: 10, snapshot_source: 'sale_transaction' },
    ])).toEqual({ profitUsd: 15, coveredQuantity: 3, totalQuantity: 4 });
  });

  it('excludes populated costs without sale-time evidence', () => {
    expect(summarizeSnapshotProfit([
      { quantity: 2, unit_price_usd: 15, unit_cost_usd_snapshot: 10, snapshot_source: 'legacy_unknown' },
    ])).toEqual({ profitUsd: 0, coveredQuantity: 0, totalQuantity: 2 });
  });
});
