import { z } from 'zod';
import type { ProfitSummary, SalesSummary, TopProduct } from '@/types/reports';

const ratioSchema = z.number().finite().min(0).max(1);

const reportPayloadSchema = z.object({
  sales_summary: z.object({
    total_sales_usd: z.number().finite().nonnegative(),
    total_sales_syp: z.number().finite().nonnegative(),
    transaction_count: z.number().int().nonnegative(),
  }),
  profit_summary: z.object({
    profit_usd: z.number().finite(),
    cost_coverage_ratio: ratioSchema,
  }),
  top_products: z.array(z.object({
    product_id: z.string().min(1),
    product_name: z.string(),
    sku: z.string().nullable(),
    quantity_sold: z.number().int().nonnegative(),
    total_usd: z.number().finite().nonnegative(),
    total_syp: z.number().finite().nonnegative(),
    profit_usd: z.number().finite(),
    profit_coverage_ratio: ratioSchema,
  })),
});

export interface SalesReportResult {
  salesSummary: SalesSummary;
  profitSummary: ProfitSummary;
  topProducts: TopProduct[];
}

export const parseSalesReportPayload = (payload: unknown): SalesReportResult => {
  const parsed = reportPayloadSchema.parse(payload);
  return {
    salesSummary: {
      totalSalesUsd: parsed.sales_summary.total_sales_usd,
      totalSalesSyp: parsed.sales_summary.total_sales_syp,
      transactionCount: parsed.sales_summary.transaction_count,
    },
    profitSummary: {
      profitUsd: parsed.profit_summary.profit_usd,
      costCoverageRatio: parsed.profit_summary.cost_coverage_ratio,
    },
    topProducts: parsed.top_products.map(product => ({
      productId: product.product_id,
      productName: product.product_name,
      sku: product.sku,
      quantitySold: product.quantity_sold,
      totalUsd: product.total_usd,
      totalSyp: product.total_syp,
      profitUsd: product.profit_usd,
      profitCoverageRatio: product.profit_coverage_ratio,
    })),
  };
};
