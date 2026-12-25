import { test, expect } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';

test('purchase invoice links open details and handle missing and invalid IDs', async ({ page }) => {
  const { tables } = await mockBusiness(page, 'manager');
  const id = '20000000-0000-4000-8000-000000000001';
  const now = new Date().toISOString();
  tables.purchase_orders.push({ id, supplier_id: tables.suppliers[0].id, supplier: tables.suppliers[0],
    order_date: now.slice(0, 10), total_usd: 20, total_syp: 250000, status: 'received', created_at: now });
  await login(page);
  await page.goto(`/purchases/${id}`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Invoice Details' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(/\/purchases$/);
  await page.goto('/purchases/20000000-0000-4000-8000-000000000099');
  await expect(page.getByRole('dialog').getByText('No data', { exact: true })).toBeVisible();
  await page.goto('/purchases/invalid');
  await expect(page.getByRole('alert')).toBeVisible();
});

test('returns read failure can be retried without losing search', async ({ page }) => {
  await mockBusiness(page, 'manager');
  let fail = true;
  await page.route('**/rest/v1/returns?*', route => fail
    ? route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: 'Forbidden' }) })
    : route.fallback());
  await login(page);
  await page.goto('/returns');
  await page.getByLabel('Search').fill('lamp');
  await expect(page.getByRole('alert')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByLabel('Search')).toHaveValue('lamp');
});

test('supplier sections announce their expanded state', async ({ page }) => {
  await mockBusiness(page, 'manager');
  await login(page);
  await page.goto('/consignment');
  const supplier = page.getByRole('button', { name: /Test supplier/ });
  await expect(supplier).toHaveAttribute('aria-expanded', 'false');
  await supplier.click();
  await expect(supplier).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('Consignment vase', { exact: true }).filter({ visible: true })).toBeVisible();
  await supplier.click();
  await expect(supplier).toHaveAttribute('aria-expanded', 'false');
});

test('report month selection sends January and December date ranges', async ({ page }) => {
  const { requests } = await mockBusiness(page, 'manager');
  await page.route('**/rest/v1/rpc/get_available_report_months', route => route.fulfill({
    contentType: 'application/json', body: JSON.stringify([{ year: 2025, month: 1 }, { year: 2025, month: 12 }]),
  }));
  await login(page);
  await page.goto('/reports');
  for (const [month, start, end] of [
    ['January', '2025-01-01', '2025-01-31'], ['December', '2025-12-01', '2025-12-31'],
  ]) {
    await page.getByRole('button', { name: 'Custom', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'By Month', exact: true }).click();
    await dialog.getByRole('button', { name: '2025', exact: true }).click();
    await dialog.getByRole('button', { name: month, exact: true }).click();
    await dialog.getByRole('button', { name: /View Month/ }).click();
    await expect.poll(() => requests.some(request => request.table === 'get_sales_report'
      && (request.body as Record<string, unknown>).p_start_date === start
      && (request.body as Record<string, unknown>).p_end_date === end)).toBe(true);
  }
});
