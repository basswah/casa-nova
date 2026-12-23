import { describe, expect, it } from 'vitest';
import { parseSalesReportPayload } from '@/features/reports/services/report-result';

const validPayload = {
  sales_summary: { total_sales_usd: 42, total_sales_syp: 42000, transaction_count: 2 },
  profit_summary: { profit_usd: 10, cost_coverage_ratio: 0.75 },
  top_products: [{
    product_id: 'p-1', product_name: 'Tea', sku: null, quantity_sold: 2,
    total_usd: 42, total_syp: 42000, profit_usd: 10, profit_coverage_ratio: 1,
  }],
};

describe('parseSalesReportPayload', () => {
  it('validates and maps the aggregate RPC contract to UI domain types', () => {
    expect(parseSalesReportPayload(validPayload)).toEqual({
      salesSummary: { totalSalesUsd: 42, totalSalesSyp: 42000, transactionCount: 2 },
      profitSummary: { profitUsd: 10, costCoverageRatio: 0.75 },
      topProducts: [{
        productId: 'p-1', productName: 'Tea', sku: null, quantitySold: 2,
        totalUsd: 42, totalSyp: 42000, profitUsd: 10, profitCoverageRatio: 1,
      }],
    });
  });

  it('rejects malformed or out-of-range financial responses', () => {
    expect(() => parseSalesReportPayload({ ...validPayload, sales_summary: { total_sales_usd: '42' } }))
      .toThrow();
    expect(() => parseSalesReportPayload({
      ...validPayload,
      profit_summary: { profit_usd: 10, cost_coverage_ratio: 1.5 },
    })).toThrow();
  });
});
