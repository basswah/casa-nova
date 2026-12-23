import { test, expect } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness, PRODUCT_ID } from './helpers/mockBusiness';

test('returns history displays recorded refunds and marks missing historical amounts', async ({ page }) => {
  const { tables } = await mockBusiness(page, 'manager');
  const common = {
    so_id: tables.sales_orders[0].id, product_id: PRODUCT_ID, quantity: 1,
    unit_price_usd: 0.333333, unit_price_syp: 333.333333, reason: 'Audit',
    created_at: new Date().toISOString(),
    sales_orders: { order_date: '2026-12-20' },
  };
  tables.returns.push(
    { ...common, id: 'return-new', refund_usd: 0.34, refund_syp: 333.34 },
    { ...common, id: 'return-old', refund_usd: null, refund_syp: null },
  );
  await login(page);
  await page.goto('/returns');
  await expect(page.getByRole('heading', { name: 'Returns History' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Totals include recorded refund amounts only');
  await expect(page.getByText('$0.34', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('333.34', { exact: true }).first()).toBeVisible();
});
