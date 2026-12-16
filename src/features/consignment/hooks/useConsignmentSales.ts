import { useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { withTimeout, DEFAULT_TIMEOUT_MS, HEAVY_TIMEOUT_MS } from '@/lib/supabase-utils';
import { fetchAllKeysetPages } from '@/lib/keyset-pagination';
import { z } from 'zod';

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
  cost_usd: number;
  cost_syp: number;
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

const splitIntoChunks = <T,>(values: T[], size: number): T[][] => {
  const chunks: T[][] = [];
  for (let offset = 0; offset < values.length; offset += size) chunks.push(values.slice(offset, offset + size));
  return chunks;
};

const settlementResultSchema = z.object({
  success: z.boolean(),
  settlement_id: z.string().optional(),
  error: z.string().optional(),
});

const fetchConsignmentSales = async (): Promise<ConsignmentSaleItem[]> => {
  const [rawItems, adjustmentsResponse] = await Promise.all([
    fetchAllKeysetPages(async (cursor, pageSize) => {
      let query = supabase.from('sales_order_items')
        .select('id,created_at,so_id,product_id,quantity,unit_price_usd,unit_price_syp,line_total_usd,line_total_syp,is_settled,settled_at,product_name_snapshot,product_sku_snapshot,unit_cost_usd_snapshot,unit_cost_syp_snapshot,supplier_id_snapshot,supplier_name_snapshot,is_consignment_snapshot,snapshot_source')
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(pageSize);
      if (cursor) query = query.or(`created_at.lt.${cursor.date},and(created_at.eq.${cursor.date},id.lt.${cursor.id})`);
      const { data, error } = await withTimeout(query, DEFAULT_TIMEOUT_MS, 'Fetch consignment sale items page');
      if (error) throw new Error(error.message);
      return (data ?? []) as RawItem[];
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

  const rawAdjustments = adjustmentsResponse;
  const productIds = [...new Set(rawItems.map(item => item.product_id).filter((id): id is string => Boolean(id)))];
  const orderIds = [...new Set(rawItems.map(item => item.so_id))];
  const supplierIds = [...new Set([
    ...rawItems.map(item => item.supplier_id_snapshot),
    ...rawAdjustments.map(item => item.supplier_id),
  ].filter((id): id is string => Boolean(id)))];

  const [productBatches, orderBatches, supplierBatches] = await Promise.all([
    Promise.all(splitIntoChunks(productIds,100).map(async ids => {
      const { data, error } = await withTimeout(
        supabase.rpc('manager_product_data', { p_product_ids: ids }),
        DEFAULT_TIMEOUT_MS,
        'Fetch consignment product snapshots',
      );
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<{ id: string; name: string; sku: string | null; supplier_id: string | null; is_consignment: boolean; cost_usd: number; cost_syp: number }>;
    })),
    Promise.all(splitIntoChunks(orderIds,100).map(async ids => {
      const { data, error } = await withTimeout(
        supabase.from('sales_orders').select('id,business_date').in('id', ids),
        DEFAULT_TIMEOUT_MS,
        'Fetch consignment order dates',
      );
      if (error) throw new Error(error.message);
      return data ?? [];
    })),
    Promise.all(splitIntoChunks(supplierIds,100).map(async ids => {
      const { data, error } = await withTimeout(
        supabase.from('suppliers').select('id,name').in('id', ids),
        DEFAULT_TIMEOUT_MS,
        'Fetch consignment suppliers',
      );
      if (error) throw new Error(error.message);
      return data ?? [];
    })),
  ]);
  const products = productBatches.flat();
  const orders = orderBatches.flat();
  const suppliers = supplierBatches.flat();

  const productMap = new Map<string, { name: string; sku: string | null; supplier_id: string | null; cost_usd: number; cost_syp: number; is_consignment: boolean }>();
  for (const product of (products ?? []) as Array<{ id: string; name: string; sku: string | null; supplier_id: string | null; is_consignment: boolean; cost_usd: number; cost_syp: number }>) {
    productMap.set(product.id, {
      name: product.name,
      sku: product.sku,
      supplier_id: product.supplier_id,
      cost_usd: Number(product.cost_usd) || 0,
      cost_syp: Number(product.cost_syp) || 0,
      is_consignment: product.is_consignment,
    });
  }
  const orderMap = new Map((orders ?? []).map(order => [order.id, order.business_date]));
  const supplierMap = new Map((suppliers ?? []).map(supplier => [supplier.id, supplier.name]));
  const result: ConsignmentSaleItem[] = [];

  for (const item of rawItems) {
    if (!item.product_id) continue;
    const product = productMap.get(item.product_id);
    const consignment = item.is_consignment_snapshot ?? product?.is_consignment ?? false;
    if (!consignment) continue;
    const supplierId = item.supplier_id_snapshot ?? product?.supplier_id ?? null;
    const costUsd = item.unit_cost_usd_snapshot === null ? product?.cost_usd ?? 0 : Number(item.unit_cost_usd_snapshot);
    const costSyp = item.unit_cost_syp_snapshot === null ? product?.cost_syp ?? 0 : Number(item.unit_cost_syp_snapshot);
    result.push({
      id: item.id,
      kind: 'sale',
      so_id: item.so_id,
      product_id: item.product_id,
      quantity: item.quantity,
      unit_price_usd: Number(item.unit_price_usd) || 0,
      unit_price_syp: Number(item.unit_price_syp) || 0,
      line_total_usd: Number(item.line_total_usd) || 0,
      line_total_syp: Number(item.line_total_syp) || 0,
      cost_usd: costUsd,
      cost_syp: costSyp,
      is_settled: item.is_settled,
      settled_at: item.settled_at,
      product_name: item.product_name_snapshot ?? product?.name ?? 'Unknown product',
      product_sku: item.product_sku_snapshot ?? product?.sku ?? null,
      supplier_id: supplierId,
      supplier_name: item.supplier_name_snapshot ?? (supplierId ? supplierMap.get(supplierId) ?? null : null),
      order_date: orderMap.get(item.so_id) ?? '',
      legacy_cost: item.unit_cost_usd_snapshot === null || item.unit_cost_syp_snapshot === null,
    });
  }

  for (const adjustment of rawAdjustments) {
    const supplierId = adjustment.supplier_id ?? '__unverified__';
    const costUsd = adjustment.unit_cost_usd_snapshot === null ? 0 : Number(adjustment.unit_cost_usd_snapshot);
    const costSyp = adjustment.unit_cost_syp_snapshot === null ? 0 : Number(adjustment.unit_cost_syp_snapshot);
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
      cost_usd: costUsd,
      cost_syp: costSyp,
      is_settled: adjustment.settlement_id !== null,
      settled_at: null,
      product_name: adjustment.product_name_snapshot,
      product_sku: null,
      supplier_id: supplierId,
      supplier_name: adjustment.supplier_name_snapshot ?? supplierMap.get(supplierId) ?? null,
      order_date: adjustment.created_at.slice(0, 10),
      legacy_cost: adjustment.amount_usd === null || adjustment.amount_syp === null,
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
  const operationIds = useRef(new Map<string, string>());

  return useMutation({
    mutationFn: async ({ supplierId, itemIds }: { supplierId: string; itemIds: string[] }) => {
      const sortedIds = [...itemIds].sort();
      const key = `${supplierId}:${sortedIds.join(',')}`;
      const operationId = operationIds.current.get(key) ?? crypto.randomUUID();
      operationIds.current.set(key, operationId);
      const { data, error } = await withTimeout(
        supabase.rpc('create_consignment_settlement', {
          p_operation_id: operationId,
          p_supplier_id: supplierId,
          p_sales_item_ids: sortedIds,
        }),
        HEAVY_TIMEOUT_MS,
        'Create consignment settlement',
      ).catch(async (err: unknown) => {
        const status = await supabase.rpc('get_operation_status', { p_operation_id: operationId });
        const statusData = status.data as { found?: boolean; result?: unknown } | null;
        if (!status.error && statusData?.found) return { data: statusData.result, error: null };
        throw err;
      });
      if (error) throw new Error(error.message);
      const result = settlementResultSchema.safeParse(data);
      if (!result.success) throw new Error('Invalid response from consignment settlement');
      if (!result.data.success) {
        operationIds.current.delete(key);
        throw new Error(result.data.error || 'Settlement failed');
      }
      operationIds.current.delete(key);
      return result.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['consignment-sales'] }),
  });
};
