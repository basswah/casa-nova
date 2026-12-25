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
    profit_syp: z.number().finite().nullable(),
    syp_coverage_ratio: ratioSchema,
    cost_coverage_ratio: ratioSchema,
  }),
  return_activity: z.object({ line_count: z.number().int().nonnegative(), unknown_count: z.number().int().nonnegative(), refund_usd: z.number().finite().nullable(), refund_syp: z.number().finite().nullable() }),
  top_products: z.array(z.object({
    product_id: z.string().min(1),
    product_name: z.string(),
    sku: z.string().nullable(),
    quantity_sold: z.number().int().nonnegative(),
    total_usd: z.number().finite().nonnegative(),
    total_syp: z.number().finite().nonnegative(),
    profit_usd: z.number().finite(),
    profit_coverage_ratio: ratioSchema,
    profit_syp: z.number().finite().nullable(),
    syp_coverage_ratio: ratioSchema.optional(),
  })),
});

export interface SalesReportResult {
  salesSummary: SalesSummary;
  profitSummary: ProfitSummary;
  topProducts: TopProduct[];
  returnActivity?: { lineCount: number; unknownCount: number; refundUsd: number | null; refundSyp: number | null };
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
      profitSyp: parsed.profit_summary.profit_syp,
      sypCoverageRatio: parsed.profit_summary.syp_coverage_ratio,
    },
    returnActivity: parsed.return_activity && { lineCount: parsed.return_activity.line_count, unknownCount: parsed.return_activity.unknown_count, refundUsd: parsed.return_activity.refund_usd, refundSyp: parsed.return_activity.refund_syp },
    topProducts: parsed.top_products.map(product => ({
      productId: product.product_id,
      productName: product.product_name,
      sku: product.sku,
      quantitySold: product.quantity_sold,
      totalUsd: product.total_usd,
      totalSyp: product.total_syp,
      profitUsd: product.profit_usd,
      profitSyp: product.profit_syp,
      sypCoverageRatio: product.syp_coverage_ratio,
      profitCoverageRatio: product.profit_coverage_ratio,
    })),
  };
};
