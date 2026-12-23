export interface SalesSummary {
  totalSalesUsd: number;
  totalSalesSyp: number;
  transactionCount: number;
}

export interface ProfitSummary {
  profitUsd: number;
  costCoverageRatio?: number;
}

export interface TopProduct {
  productId: string;
  productName: string;
  sku: string | null;
  quantitySold: number;
  totalUsd: number;
  totalSyp: number;
  profitUsd: number;
  profitCoverageRatio?: number;
}

export interface DateRange {
  start: string;
  end: string;
}
