import { test, expect } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';

test('sales search uses sale-time names and partial returns submit the chosen quantity', async ({ page }) => {
  const { tables } = await mockBusiness(page, 'manager');
  tables.products[0].name = 'Renamed lamp';
  let submitted: Record<string, unknown> | undefined;
  await page.route('**/rest/v1/rpc/create_return_v2', route => {
    submitted = route.request().postDataJSON() as Record<string, unknown>;
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Test rejection' }) });
  });
  await login(page);
  await page.goto('/sales');
  await page.getByLabel('Search').fill('Test lamp');
  const card = page.getByRole('button', { name: /Completed/ }).first();
  await expect(card).toHaveAttribute('aria-expanded', 'false');
  await card.click();
  await expect(card).toHaveAttribute('aria-expanded', 'true');
  const row = page.locator('tbody tr').filter({ hasText: 'Test lamp' });
  await row.getByRole('button', { name: 'Return', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('spinbutton').fill('1');
  await expect(dialog.getByText('$25.00', { exact: true })).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Confirm Return' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Test rejection');
  expect(submitted?.p_items).toEqual([expect.objectContaining({ quantity: 1, item_id: tables.sales_order_items[0].id })]);
});

test('returns preserve valid records and link to their sale', async ({ page }) => {
  const { tables } = await mockBusiness(page, 'manager');
  const order = tables.sales_orders[0];
  const base = { so_id: order.id, product_id: tables.products[0].id, quantity: 1,
    unit_price_usd: 25, unit_price_syp: 312500, refund_usd: 25, refund_syp: 312500,
    reason: 'Damaged item', created_at: new Date().toISOString(), sales_orders: { order_date: order.order_date },
    sales_order_items: { product_name_snapshot: 'Original lamp', snapshot_source: 'sale_transaction' } };
  tables.returns.push({ ...base, id: 'good' }, { ...base, id: 'bad', quantity: -1 });
  await login(page);
  await page.goto('/returns');
  await expect(page.getByRole('status')).toContainText('1 invalid return');
  await expect(page.getByText('Original lamp', { exact: true }).first()).toBeVisible();
  await page.getByRole('link', { name: String(order.id).slice(0, 8), exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/sales\\?order=${order.id}$`));
  await expect(page.getByRole('button', { name: /Completed/ }).first()).toHaveAttribute('aria-expanded', 'true');
});
