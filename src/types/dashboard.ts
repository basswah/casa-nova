import type { SalesOrder } from '@/types/sales';
import type { PurchaseOrder } from '@/types/purchases';

export interface DashboardData {
  todaySalesUsd: number;
  todaySalesSyp: number;
  todaySalesCount: number;
  totalProducts: number;
  lowStockCount: number;
  recentSales: SalesOrder[];
  recentPurchaseOrders: PurchaseOrder[];
}
