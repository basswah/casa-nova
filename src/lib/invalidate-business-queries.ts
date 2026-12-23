import type { QueryClient } from '@tanstack/react-query';
import type { OperationType } from './pending-store';

const inventory = ['products', 'pos-products', 'product-names', 'dashboard'] as const;
const sales = ['sales-orders', 'sales-order-items', 'sales-order-items-bulk', 'returns', 'reports', 'consignment-sales'] as const;
const purchases = ['purchase-orders', 'purchase-order', 'purchase-order-items', 'purchase-returns'] as const;

const affected: Record<OperationType, readonly string[]> = {
  sale: [...inventory, ...sales],
  sales_return: [...inventory, ...sales],
  purchase_invoice: [...inventory, ...purchases],
  purchase_return: [...inventory, ...purchases],
  purchase_return_void: [...inventory, ...purchases],
  purchase_order_cancel: [...inventory, ...purchases],
  stock_adjustment: inventory,
  consignment_settlement: ['consignment-sales', 'dashboard'],
  supplier_create: ['suppliers', ...purchases],
  settings_write: ['settings', 'products', 'pos-products', 'dashboard', 'reports'],
  account_create: ['admin'],
};

export const invalidateBusinessQueries = (client: QueryClient, operation: OperationType) =>
  Promise.all(affected[operation].map(key => client.invalidateQueries({ queryKey: [key] })));

export const invalidateCatalogQueries = (client: QueryClient) =>
  Promise.all(inventory.map(key => client.invalidateQueries({ queryKey: [key] })));
