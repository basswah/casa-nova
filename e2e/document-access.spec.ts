import { test, expect } from '@playwright/test';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';

test('manager reads consignment snapshots and cancels a pending order through the protected RPC', async ({ page }) => {
  const { tables, requests } = await mockBusiness(page, 'manager');
  const orderId = '20000000-0000-4000-8000-000000000001';
  const now = new Date().toISOString();
  tables.purchase_orders.push({ id: orderId, supplier_id: tables.suppliers[0].id, supplier: tables.suppliers[0],
    order_date: now.slice(0, 10), total_usd: 20, total_syp: 250000, status: 'pending', created_at: now });
  await login(page);
  await page.goto('/consignment');
  await expect(page.getByRole('button', { name: /Test supplier/ })).toBeVisible();
  expect(requests.some(r => r.table === 'get_consignment_sale_items_page')).toBe(true);
  await page.goto('/purchases');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByText('Cancelled', { exact: true }).first()).toBeVisible();
  const cancellation = requests.find(r => r.table === 'cancel_pending_purchase_order');
  expect(cancellation?.body).toMatchObject({ p_order_id: orderId, p_operation_id: expect.any(String) });
});
