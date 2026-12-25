export interface SalesSummary {
  totalSalesUsd: number;
  totalSalesSyp: number;
  transactionCount: number;
}

export interface ProfitSummary {
  profitUsd: number;
  profitSyp?: number | null;
  sypCoverageRatio?: number;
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
  profitSyp?: number | null;
  sypCoverageRatio?: number;
}

export interface DateRange {
  start: string;
  end: string;
}
