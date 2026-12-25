import type { Page } from '@playwright/test';
import { mockApp } from './mockApp';
import { priceDiscountedLines, type PriceLineInput } from '../../src/lib/pricing';

export const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const CATEGORY_ID = '10000000-0000-4000-8000-000000000002';
const SUPPLIER_ID = '10000000-0000-4000-8000-000000000003';
const ORDER_ID = '10000000-0000-4000-8000-000000000004';
const CONSIGNMENT_ID = '10000000-0000-4000-8000-000000000005';

export const mockBusiness = async (page: Page, role: 'admin' | 'manager' | 'cashier' = 'admin',
  options: { getUserId?: () => string } = {}) => {
  await mockApp(page, role, options);
  const now = new Date().toISOString();
  const category = { id: CATEGORY_ID, name: 'Test category', created_at: now };
  const tables: Record<string, Record<string, unknown>[]> = {
    products: [{
      id: PRODUCT_ID, name: 'Test lamp', sku: 'LAMP-001', image_url: null,
      category_id: CATEGORY_ID, category, price_usd: 25, price_syp: 312500,
      cost_usd: 10, cost_syp: 125000, quantity: 3, is_consignment: false,
      supplier_id: null, created_at: now, updated_at: now,
    }, {
      id: CONSIGNMENT_ID, name: 'Consignment vase', sku: 'VASE-001', image_url: null,
      category_id: CATEGORY_ID, category, price_usd: 40, price_syp: 500000,
      cost_usd: 20, cost_syp: 250000, quantity: 0, is_consignment: true,
      supplier_id: SUPPLIER_ID, created_at: now, updated_at: now,
    }],
    categories: [category],
    suppliers: [{ id: SUPPLIER_ID, name: 'Test supplier', contact_info: null, created_at: now }],
    settings: [['exchange_rate', '12500'], ['store_name', 'Test store'], ['store_address', 'Test address']]
      .map(([key,value]) => ({ id: crypto.randomUUID(), key, value, updated_at: now })),
    sales_orders: [{ id: ORDER_ID, order_date: now.slice(0,10), business_date: now.slice(0,10), total_usd: 90, total_syp: 1125000,
      payment_method: 'cash', status: 'completed', created_at: now }],
    sales_order_items: [
      { id: crypto.randomUUID(), so_id: ORDER_ID, product_id: PRODUCT_ID, quantity: 2,
        unit_price_usd: 25, unit_price_syp: 312500, line_total_usd: 50, line_total_syp: 625000,
        product_name_snapshot: 'Test lamp', product_sku_snapshot: 'LAMP-001', unit_cost_usd_snapshot: 10,
        unit_cost_syp_snapshot: 125000, supplier_id_snapshot: null, supplier_name_snapshot: null,
        is_consignment_snapshot: false, snapshot_source: 'sale_transaction',
        is_settled: false, settled_at: null, created_at: now },
      { id: crypto.randomUUID(), so_id: ORDER_ID, product_id: CONSIGNMENT_ID, quantity: 1,
        unit_price_usd: 40, unit_price_syp: 500000, line_total_usd: 40, line_total_syp: 500000,
        product_name_snapshot: 'Consignment vase', product_sku_snapshot: 'VASE-001', unit_cost_usd_snapshot: 20,
        unit_cost_syp_snapshot: 250000, supplier_id_snapshot: SUPPLIER_ID, supplier_name_snapshot: 'Test supplier',
        is_consignment_snapshot: true, snapshot_source: 'sale_transaction',
        is_settled: false, settled_at: null, created_at: now },
    ],
    purchase_orders: [], purchase_order_items: [], purchase_needs: [], purchase_returns: [], returns: [],
    consignment_settlement_adjustments: [],
  };
  const requests: { table: string; method: string; body: unknown }[] = [];
  const operationResults = new Map<string, Record<string, unknown>>();
  await page.route('**/functions/v1/manage-users/**', route => route.fulfill({
    contentType: 'application/json', body: JSON.stringify(route.request().url().includes('/users-page?')
      ? { users: [{ id: 'test-admin', email: 'test@example.com', createdAt: now, lastSignIn: null,
          profile: { id: 'test-admin', email: 'test@example.com', display_name: 'Test User', role, is_active: true, created_at: now, updated_at: now } }], nextPage: null }
      : []),
  }));
  await page.route('**/rest/v1/**', route => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.split('/').pop()!;
    if (table === 'profiles') return route.fallback();
    const method = request.method();
    const body = request.postData() ? request.postDataJSON() as Record<string, unknown> : {};
    requests.push({ table, method, body });
    const respond = (data: unknown, status = 200, count?: number) => route.fulfill({
      status, contentType: 'application/json', headers: {
        'content-range': `0-${Math.max((count ?? 1) - 1,0)}/${count ?? 1}`,
        'access-control-expose-headers': 'content-range',
      }, body: method === 'HEAD' ? '' : JSON.stringify(data),
    });
    if (url.pathname.includes('/rpc/')) {
      if (table === 'get_consignment_sale_items_page') {
        const date = body.p_cursor_created_at as string | null;
        const id = body.p_cursor_id as string | null;
        const rows = [...tables.sales_order_items].sort((a,b) =>
          String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)));
        return respond(rows.filter(row => !date || String(row.created_at) < date
          || (row.created_at === date && String(row.id) < String(id))).slice(0,Number(body.p_limit)));
      }
      if (table === 'cancel_pending_purchase_order') {
        const operationId = String(body.p_operation_id);
        const existing = operationResults.get(operationId);
        if (existing) return respond(existing);
        const order = tables.purchase_orders.find(row => row.id === body.p_order_id && row.status === 'pending');
        if (!order) return respond({ success: false, error: 'Only pending purchase orders can be cancelled' });
        order.status = 'cancelled';
        const result = { success: true, order_id: String(order.id) };
        operationResults.set(operationId, result);
        return respond(result);
      }
      if (table === 'manager_product_data') {
        const ids = body.p_product_ids as string[] | null;
        return respond(tables.products.filter(row => !ids || ids.includes(String(row.id))));
      }
      if (table === 'complete_sale_v2' || table === 'complete_sale_v3') {
        const operationId = String(body.p_operation_id);
        const existing = operationResults.get(operationId);
        if (existing) return respond(existing);
        const id = crypto.randomUUID();
        const base = body.p_items as PriceLineInput[];
        const items = table === 'complete_sale_v3'
          ? priceDiscountedLines(base, Number(body.p_discount)).items : base;
        let totalUsd = 0;
        let totalSyp = 0;
        for (const item of items) {
          const product = tables.products.find(row => row.id === item.product_id)!;
          product.quantity = Number(product.quantity) - Number(item.quantity);
          totalUsd += Number(item.quantity) * Number(item.unit_price_usd);
          totalSyp += Number(item.quantity) * Number(item.unit_price_syp);
          tables.sales_order_items.push({ ...item, id: crypto.randomUUID(), so_id: id, created_at: now,
            line_total_usd: Number(item.quantity) * Number(item.unit_price_usd),
            line_total_syp: Number(item.quantity) * Number(item.unit_price_syp) });
        }
        tables.sales_orders.push({ id, total_usd: totalUsd, total_syp: totalSyp,
          payment_method: body.p_payment_method ?? 'cash', status: 'completed', order_date: now.slice(0,10),
          business_date: now.slice(0,10), created_at: now });
        const result = { success: true, order_id: id };
        operationResults.set(operationId, result);
        return respond(result);
      }
      if (table === 'get_operation_status') {
        const result = operationResults.get(String(body.p_operation_id));
        return respond(result ? { found: true, result } : { found: false });
      }
      if (table === 'get_sales_report') {
        return respond({ sales_summary: { total_sales_usd: 90, total_sales_syp: 1125000, transaction_count: 1 },
          profit_summary: { profit_usd: 20, cost_coverage_ratio: 1, profit_syp: 10000, syp_coverage_ratio: 1 }, return_activity: { line_count: 0, unknown_count: 0, refund_usd: null, refund_syp: null }, top_products: [] });
      }
      if (table === 'get_available_report_months') return respond([]);
      if (table === 'get_sales_orders_page') {
        const cursorDate = body.p_cursor_date as string | null;
        const cursorId = body.p_cursor_id as string | null;
        const pageSize = Number(body.p_page_size ?? 50);
        const sorted = [...tables.sales_orders].sort((a,b) =>
          String(b.business_date).localeCompare(String(a.business_date)) || String(b.id).localeCompare(String(a.id)));
        const remaining = cursorDate && cursorId ? sorted.filter(row =>
          String(row.business_date) < cursorDate || (String(row.business_date) === cursorDate && String(row.id) < cursorId)) : sorted;
        const items = remaining.slice(0,pageSize);
        const hasMore = remaining.length > pageSize;
        const last = items.at(-1);
        return respond({ items, has_more: hasMore,
          next_cursor: hasMore && last ? { date: last.business_date, id: last.id } : null });
      }
      if (table === 'save_settings_v2') {
        const operationId = String(body.p_operation_id);
        const existing = operationResults.get(operationId);
        if (existing) return respond(existing);
        const values = body.p_values as Record<string, string>;
        const expected = body.p_expected as Record<string, string>;
        if (Object.entries(expected).some(([key, value]) => (tables.settings.find(row => row.key === key)?.value ?? '') !== value)) {
          return respond({ success: false, error: 'Settings changed elsewhere' });
        }
        for (const [key, value] of Object.entries(values)) {
          const setting = tables.settings.find(row => row.key === key);
          if (setting) setting.value = value;
        }
        if ('exchange_rate' in values) {
        const rate=Number(values.exchange_rate);
        const setting=tables.settings.find(row=>row.key==='exchange_rate')!;
        setting.value=String(rate);
        for(const product of tables.products){
          product.price_syp=Math.round(Number(product.price_usd)*rate);
          product.cost_syp=Math.round(Number(product.cost_usd)*rate);
        }
        }
        const result = { success: true, count: 'exchange_rate' in values ? tables.products.length : 0 };
        operationResults.set(operationId, result);
        return respond(result);
      }
      return respond({ message: `Unimplemented test RPC: ${table}` }, 400);
    }
    if (!(table in tables)) return respond({ message: `Unknown test table: ${table}` }, 400);
    const matches = (row: Record<string, unknown>) => [...url.searchParams].every(([key, filter]) => {
      if (['select','order','limit','offset','on_conflict'].includes(key)) return true;
      const [op, ...valueParts] = filter.split('.');
      const value = valueParts.join('.');
      if (op === 'eq') return String(row[key]) === value;
      if (op === 'gt') return Number(row[key]) > Number(value);
      if (op === 'lte') return typeof row[key] === 'number' ? Number(row[key]) <= Number(value) : String(row[key]) <= value;
      if (op === 'gte') return String(row[key]) >= value;
      if (op === 'lt') return String(row[key]) < value;
      if (op === 'in') return value.replace(/^\(|\)$/g,'').split(',').includes(String(row[key]));
      return true;
    });
    let rows = tables[table].filter(matches);
    if (method === 'POST') {
      const entries = Array.isArray(body) ? body as Record<string,unknown>[] : [body];
      rows = entries.map(entry => {
        const existing = table === 'settings' ? tables[table].find(row => row.key === entry.key) : undefined;
        if (existing) { Object.assign(existing,entry); return existing; }
        const row = { id: crypto.randomUUID(), created_at: now, updated_at: now, ...entry };
        tables[table].push(row);
        return row;
      });
    } else if (method === 'PATCH') rows.forEach(row => Object.assign(row,body));
    else if (method === 'DELETE') tables[table] = tables[table].filter(row => !matches(row));
    const count = rows.length;
    const offset = Number(url.searchParams.get('offset') ?? 0);
    rows = rows.slice(offset,offset + Number(url.searchParams.get('limit') ?? 1000));
    return respond(request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows,200,count);
  });
  return { tables, requests };
};
