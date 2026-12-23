import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { withTimeout, DEFAULT_TIMEOUT_MS } from '@/lib/supabase-utils';
import { fetchAllKeysetPages } from '@/lib/keyset-pagination';
import { useRetryableOperation } from '@/lib/use-retryable-operation';
import { settleConsignment, type SettlementReview } from '../services/settlement';
import { z } from 'zod';
import { salesOrderItemSchema } from '@/types/schemas';
import { formatStoreDate } from '@/lib/store-day';
import { invalidateBusinessQueries } from '@/lib/invalidate-business-queries';

export interface ConsignmentSaleItem {
  id: string;
  kind: 'sale' | 'return_adjustment';
  so_id: string;
  product_id: string;
  quantity: number;
  unit_price_usd: number;
  unit_price_syp: number;
  line_total_usd: number;
  line_total_syp: number;
  cost_usd: number | null;
  cost_syp: number | null;
  is_settled: boolean;
  settled_at: string | null;
  product_name: string;
  product_sku: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  order_date: string;
  legacy_cost: boolean;
}

export interface SupplierSettlement {
  supplier_id: string;
  supplier_name: string;
  items: ConsignmentSaleItem[];
  total_quantity: number;
  total_cost_usd: number;
  total_cost_syp: number;
  settled_quantity: number;
  unsettled_quantity: number;
  settled_cost_usd: number;
  unsettled_cost_usd: number;
}

interface RawItem {
  id: string;
  created_at: string;
  so_id: string;
  product_id: string | null;
  quantity: number;
  unit_price_usd: number;
  unit_price_syp: number;
  line_total_usd: number;
  line_total_syp: number;
  is_settled: boolean;
  settled_at: string | null;
  product_name_snapshot: string | null;
  product_sku_snapshot: string | null;
  unit_cost_usd_snapshot: number | null;
  unit_cost_syp_snapshot: number | null;
  supplier_id_snapshot: string | null;
  supplier_name_snapshot: string | null;
  is_consignment_snapshot: boolean | null;
  snapshot_source: string;
}

const rawItemSchema = salesOrderItemSchema.extend({
  is_settled: z.boolean(), settled_at: z.string().nullable(),
  product_name_snapshot: z.string().nullable(), product_sku_snapshot: z.string().nullable(),
  unit_cost_usd_snapshot: z.number().finite().nonnegative().nullable(),
  unit_cost_syp_snapshot: z.number().finite().nonnegative().nullable(),
  supplier_id_snapshot: z.string().nullable(), supplier_name_snapshot: z.string().nullable(),
  is_consignment_snapshot: z.boolean().nullable(), snapshot_source: z.string(),
});

const adjustmentSchema = z.object({
  id: z.string().min(1), settlement_id: z.string().nullable(), sales_order_item_id: z.string().nullable(),
  supplier_id: z.string().nullable(), supplier_name_snapshot: z.string().nullable(),
  product_name_snapshot: z.string(), quantity_delta: z.number().int().negative(),
  unit_cost_usd_snapshot: z.number().finite().nonnegative().nullable(),
  unit_cost_syp_snapshot: z.number().finite().nonnegative().nullable(),
  amount_usd: z.number().finite().nullable(), amount_syp: z.number().finite().nullable(),
  source: z.enum(['return_after_settlement', 'legacy_unverified']),
  created_at: z.string().refine(value => Number.isFinite(Date.parse(value)), 'Invalid adjustment date'),
});

const splitIntoChunks = <T,>(values: T[], size: number): T[][] => {
  const chunks: T[][] = [];
  for (let offset = 0; offset < values.length; offset += size) chunks.push(values.slice(offset, offset + size));
  return chunks;
};

const isKnownCost = (value: number | null): value is number =>
  value !== null && Number.isFinite(value) && value >= 0;

export const fetchConsignmentSales = async (): Promise<ConsignmentSaleItem[]> => {
  const [rawItems, adjustmentsResponse] = await Promise.all([
    fetchAllKeysetPages(async (cursor, pageSize) => {
      const { data, error } = await withTimeout(supabase.rpc('get_consignment_sale_items_page', {
        p_cursor_created_at: cursor?.date ?? null, p_cursor_id: cursor?.id ?? null, p_limit: pageSize,
      }), DEFAULT_TIMEOUT_MS, 'Fetch consignment sale items page');
      if (error) throw new Error(error.message);
      return z.array(rawItemSchema).parse(data) satisfies RawItem[];
    }, item => item.created_at, 500),
    fetchAllKeysetPages(async (cursor, pageSize) => {
      let query = supabase.from('consignment_settlement_adjustments')
        .select('id,settlement_id,sales_order_item_id,supplier_id,supplier_name_snapshot,product_name_snapshot,quantity_delta,unit_cost_usd_snapshot,unit_cost_syp_snapshot,amount_usd,amount_syp,source,created_at')
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(pageSize);
      if (cursor) query = query.or(`created_at.lt.${cursor.date},and(created_at.eq.${cursor.date},id.lt.${cursor.id})`);
      const { data, error } = await withTimeout(query, DEFAULT_TIMEOUT_MS, 'Fetch consignment return adjustments page');
      if (error) throw new Error(error.message);
      return data ?? [];
    }, adjustment => adjustment.created_at, 500),
  ]);

  const rawAdjustments = adjustmentSchema.array().parse(adjustmentsResponse);
  const orderIds = [...new Set(rawItems.map(item => item.so_id))];
  const orderBatches = await Promise.all(splitIntoChunks(orderIds,100).map(async ids => {
      const { data, error } = await withTimeout(
        supabase.from('sales_orders').select('id,business_date').in('id', ids),
        DEFAULT_TIMEOUT_MS,
        'Fetch consignment order dates',
      );
      if (error) throw new Error(error.message);
      return data ?? [];
    }));
  const orders = orderBatches.flat();
  const orderMap = new Map((orders ?? []).map(order => [order.id, order.business_date]));
  const itemMap = new Map(rawItems.map(item => [item.id, item]));
  const returnedAfterSettlement = new Map<string, number>();
  for (const adjustment of rawAdjustments) {
    if (adjustment.sales_order_item_id) {
      const id = adjustment.sales_order_item_id;
      returnedAfterSettlement.set(id, (returnedAfterSettlement.get(id) ?? 0) - adjustment.quantity_delta);
    }
  }
  const result: ConsignmentSaleItem[] = [];

  for (const item of rawItems) {
    if (item.snapshot_source === 'sale_transaction' && item.is_consignment_snapshot === false) continue;
    if (!item.is_settled && item.quantity === 0) continue;
    const verified = item.snapshot_source === 'sale_transaction' && item.is_consignment_snapshot === true
      && Boolean(item.supplier_id_snapshot) && isKnownCost(item.unit_cost_usd_snapshot)
      && isKnownCost(item.unit_cost_syp_snapshot);
    result.push({
      id: item.id,
      kind: 'sale',
      so_id: item.so_id,
      product_id: item.product_id ?? '',
      quantity: item.quantity + (item.is_settled ? (returnedAfterSettlement.get(item.id) ?? 0) : 0),
      unit_price_usd: Number(item.unit_price_usd) || 0,
      unit_price_syp: Number(item.unit_price_syp) || 0,
      line_total_usd: Number(item.line_total_usd) || 0,
      line_total_syp: Number(item.line_total_syp) || 0,
      cost_usd: verified ? item.unit_cost_usd_snapshot : null,
      cost_syp: verified ? item.unit_cost_syp_snapshot : null,
      is_settled: item.is_settled,
      settled_at: item.settled_at,
      product_name: item.product_name_snapshot ?? 'Unknown product',
      product_sku: item.product_sku_snapshot,
      supplier_id: verified ? item.supplier_id_snapshot : null,
      supplier_name: verified ? item.supplier_name_snapshot : null,
      order_date: orderMap.get(item.so_id) ?? '',
      legacy_cost: !verified,
    });
  }

  for (const adjustment of rawAdjustments) {
    const sale = adjustment.sales_order_item_id ? itemMap.get(adjustment.sales_order_item_id) : undefined;
    const verified = adjustment.source === 'return_after_settlement' && Boolean(adjustment.supplier_id)
      && isKnownCost(adjustment.unit_cost_usd_snapshot) && isKnownCost(adjustment.unit_cost_syp_snapshot)
      && adjustment.amount_usd !== null && adjustment.amount_syp !== null
      && sale?.snapshot_source === 'sale_transaction' && sale.is_consignment_snapshot === true
      && sale.supplier_id_snapshot === adjustment.supplier_id
      && sale.unit_cost_usd_snapshot === adjustment.unit_cost_usd_snapshot
      && sale.unit_cost_syp_snapshot === adjustment.unit_cost_syp_snapshot;
    result.push({
      id: `adjustment:${adjustment.id}`,
      kind: 'return_adjustment',
      so_id: '',
      product_id: '',
      quantity: adjustment.quantity_delta,
      unit_price_usd: 0,
      unit_price_syp: 0,
      line_total_usd: Number(adjustment.amount_usd) || 0,
      line_total_syp: Number(adjustment.amount_syp) || 0,
      cost_usd: verified ? adjustment.unit_cost_usd_snapshot : null,
      cost_syp: verified ? adjustment.unit_cost_syp_snapshot : null,
      is_settled: adjustment.settlement_id !== null,
      settled_at: null,
      product_name: adjustment.product_name_snapshot,
      product_sku: null,
      supplier_id: verified ? adjustment.supplier_id : null,
      supplier_name: verified ? adjustment.supplier_name_snapshot : null,
      order_date: formatStoreDate(new Date(adjustment.created_at)),
      legacy_cost: !verified,
    });
  }
  return result;
};

export const useConsignmentSales = () => useQuery({
  queryKey: ['consignment-sales'],
  queryFn: fetchConsignmentSales,
  staleTime: 30000,
});

export const useSettleAllForSupplier = () => {
  const qc = useQueryClient();
  const retryable = useRetryableOperation('consignment_settlement');

  return useMutation({
    mutationFn: async (review: SettlementReview) => {
      const sorted = { ...review, itemIds: [...review.itemIds].sort(), adjustmentIds: [...review.adjustmentIds].sort() };
      return retryable(sorted, operationId => settleConsignment(operationId, sorted));
    },
    onSuccess: () => { void invalidateBusinessQueries(qc, 'consignment_settlement'); },
  });
};
