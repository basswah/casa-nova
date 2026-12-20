export interface SnapshotProfitLine {
  quantity: number;
  unit_price_usd: number;
  unit_cost_usd_snapshot: number | null;
  snapshot_source: string;
}

export interface SnapshotProfitSummary {
  profitUsd: number;
  coveredQuantity: number;
  totalQuantity: number;
}

export const summarizeSnapshotProfit = (items: SnapshotProfitLine[]): SnapshotProfitSummary => {
  return items.reduce<SnapshotProfitSummary>((summary, item) => {
    summary.totalQuantity += item.quantity;
    if (item.snapshot_source === 'sale_transaction' && item.unit_cost_usd_snapshot !== null
      && Number.isFinite(item.unit_cost_usd_snapshot) && item.unit_cost_usd_snapshot >= 0) {
      summary.profitUsd += item.quantity * (item.unit_price_usd - item.unit_cost_usd_snapshot);
      summary.coveredQuantity += item.quantity;
    }
    return summary;
  }, { profitUsd: 0, coveredQuantity: 0, totalQuantity: 0 });
};
