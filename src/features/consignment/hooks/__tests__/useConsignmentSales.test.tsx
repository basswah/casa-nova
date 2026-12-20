import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchConsignmentSales, useSettleAllForSupplier } from '../useConsignmentSales';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

const mocks = vi.hoisted(() => ({ pages: vi.fn(), rpc: vi.fn(), in: vi.fn() }));
vi.mock('@/lib/keyset-pagination', () => ({ fetchAllKeysetPages: mocks.pages }));
vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: mocks.rpc, from: () => ({ select: () => ({ in: mocks.in }) }) },
}));

const Providers = ({ children }: { children: ReactNode }) => {
  const [client] = useState(() => new QueryClient({ defaultOptions: { mutations: { retry: false } } }));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

describe('historical consignment costs', () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it('does not assign current catalog costs or supplier to an unknown historical sale', async () => {
    mocks.pages.mockResolvedValueOnce([{
      id: 'line', so_id: 'order', product_id: 'product', quantity: 2,
      unit_price_usd: 10, unit_price_syp: 1000, line_total_usd: 20, line_total_syp: 2000,
      is_settled: false, settled_at: null, product_name_snapshot: 'Old name',
      product_sku_snapshot: null, unit_cost_usd_snapshot: null, unit_cost_syp_snapshot: null,
      supplier_id_snapshot: null, supplier_name_snapshot: null,
      is_consignment_snapshot: null, snapshot_source: 'legacy_unknown',
    }]).mockResolvedValueOnce([]);
    mocks.rpc.mockResolvedValue({ data: [{
      id: 'product', name: 'Current name', sku: null, supplier_id: 'new-supplier',
      cost_usd: 99, cost_syp: 9900, is_consignment: true,
    }], error: null });
    mocks.in.mockResolvedValue({ data: [{ id: 'order', business_date: '2026-01-01' }], error: null });
    const [line] = await fetchConsignmentSales();
    expect(line).toMatchObject({
      legacy_cost: true, cost_usd: null, cost_syp: null, supplier_id: null, supplier_name: null,
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('uses sale-time values for verified consignment and rejects populated legacy values', async () => {
    const item = {
      id: 'line', so_id: 'order', product_id: 'product', quantity: 1,
      unit_price_usd: 10, unit_price_syp: 1000, line_total_usd: 10, line_total_syp: 1000,
      is_settled: false, settled_at: null, product_name_snapshot: 'Sale name', product_sku_snapshot: null,
      unit_cost_usd_snapshot: 7, unit_cost_syp_snapshot: 700, supplier_id_snapshot: 'original',
      supplier_name_snapshot: 'Original supplier', is_consignment_snapshot: true, snapshot_source: 'sale_transaction',
    };
    mocks.pages.mockResolvedValueOnce([item, { ...item, id: 'legacy', snapshot_source: 'legacy_unknown' }])
      .mockResolvedValueOnce([]);
    mocks.in.mockResolvedValue({ data: [{ id: 'order', business_date: '2026-01-01' }], error: null });
    const [verified, legacy] = await fetchConsignmentSales();
    expect(verified).toMatchObject({ cost_usd: 7, cost_syp: 700, supplier_id: 'original', legacy_cost: false });
    expect(legacy).toMatchObject({ cost_usd: null, cost_syp: null, supplier_id: null, legacy_cost: true });
  });

  it('keeps a credit linked to an unverified sale out of verified totals', async () => {
    mocks.pages.mockResolvedValueOnce([{
      id: 'legacy', so_id: 'order', product_id: 'product', quantity: 1,
      unit_price_usd: 10, unit_price_syp: 1000, line_total_usd: 10, line_total_syp: 1000,
      is_settled: true, settled_at: null, product_name_snapshot: 'Legacy', product_sku_snapshot: null,
      unit_cost_usd_snapshot: 7, unit_cost_syp_snapshot: 700, supplier_id_snapshot: 'supplier',
      supplier_name_snapshot: 'Supplier', is_consignment_snapshot: true, snapshot_source: 'legacy_unknown',
    }]).mockResolvedValueOnce([{
      id: 'credit', sales_order_item_id: 'legacy', supplier_id: 'supplier', supplier_name_snapshot: 'Supplier',
      product_name_snapshot: 'Legacy', quantity_delta: -1, unit_cost_usd_snapshot: 7, unit_cost_syp_snapshot: 700,
      amount_usd: -7, amount_syp: -700, source: 'return_after_settlement', created_at: '2026-01-01',
    }]);
    mocks.in.mockResolvedValue({ data: [{ id: 'order', business_date: '2026-01-01' }], error: null });
    const [, credit] = await fetchConsignmentSales();
    expect(credit).toMatchObject({ legacy_cost: true, cost_usd: null, supplier_id: null });
  });

  it('retains the operation ID when a settlement success response is incomplete', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { success: true }, error: null })
      .mockResolvedValueOnce({ data: { success: true, settlement_id: 'settlement',
        total_cost_usd: 7, total_cost_syp: 700, has_legacy_cost: false }, error: null });
    const { result } = renderHook(() => useSettleAllForSupplier(), { wrapper: Providers });
    await act(async () => {
      await expect(result.current.mutateAsync({ supplierId: 'supplier', itemIds: ['line'] })).rejects.toThrow();
      await expect(result.current.mutateAsync({ supplierId: 'other', itemIds: ['other-line'] })).rejects.toThrow();
      await expect(result.current.mutateAsync({ supplierId: 'supplier', itemIds: ['line'] })).resolves.toMatchObject({
        settlement_id: 'settlement',
      });
    });
    expect(mocks.rpc.mock.calls[0][1].p_operation_id).toBe(mocks.rpc.mock.calls[1][1].p_operation_id);
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });
});
vi.mock('@/lib/operation-actor', () => ({ getOperationActor: () => 'test-user' }));
