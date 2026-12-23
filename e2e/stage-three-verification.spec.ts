import { test, expect } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness, PRODUCT_ID } from './helpers/mockBusiness';

const invoiceId = '20000000-0000-4000-8000-000000000001';

async function seedInvoices(page: import('@playwright/test').Page) {
  const business = await mockBusiness(page);
  const { tables } = business;
  const date = '2026-12-20T10:00:00Z';
  const supplier = tables.suppliers[0];
  for (const [index, status] of ['received', 'pending', 'cancelled'].entries()) {
    tables.purchase_orders.push({
      id: index === 0 ? invoiceId : `20000000-0000-4000-8000-00000000000${index + 1}`,
      supplier_id: supplier.id, supplier, order_date: '2026-12-20', created_at: date,
      status, total_usd: (index + 1) * 7.5, total_syp: (index + 1) * 97500,
    });
  }
  tables.purchase_order_items.push({
    id: 'item-1', po_id: invoiceId, product_id: PRODUCT_ID, product_name_snapshot: 'Original lamp',
    quantity: 3, unit_price_usd: 2.5, unit_price_syp: 32500,
    line_total_usd: 7.5, line_total_syp: 97500, created_at: date,
  });
  return business;
}

test('invoice status values and historical line name remain distinct', async ({ page }) => {
  await seedInvoices(page);
  await login(page);
  await page.goto('/purchases');
  for (const [label, value] of [
    ['Received invoices (USD)', '$7.50'], ['Pending invoices (USD)', '$15.00'], ['Cancelled invoices (USD)', '$22.50'],
  ]) {
    await expect(page.getByText(label, { exact: true }).locator('..')).toContainText(value);
  }
  await page.goto(`/purchases/${invoiceId}`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Invoice total', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('rowheader', { name: 'Original lamp' })).toBeVisible();
  await expect(dialog.getByLabel('Order ID')).toHaveValue(invoiceId);
  await expect(dialog.getByText('7.50 USD', { exact: false }).first()).toBeVisible();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await dialog.getByRole('button', { name: 'Copy invoice ID' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Invoice ID copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(invoiceId);
});

test('failed invoice lines do not show zero and can be retried', async ({ page }) => {
  await seedInvoices(page);
  let fail = true;
  await page.route('**/rest/v1/purchase_order_items?**', route => fail
    ? route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"Forbidden"}' })
    : route.fallback());
  await login(page);
  await page.goto(`/purchases/${invoiceId}`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByText('Items (0)')).toHaveCount(0);
  fail = false;
  await dialog.getByRole('button', { name: 'Retry' }).click();
  await expect(dialog.getByRole('rowheader', { name: 'Original lamp' })).toBeVisible();
});

test('invalid invoice URL offers a direct return without the invoice list', async ({ page }) => {
  await mockBusiness(page);
  await login(page);
  await page.goto('/purchases/not-a-uuid');
  await expect(page.getByRole('heading', { name: 'Invalid invoice link' })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ New Invoice' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to invoices' }).click();
  await expect(page).toHaveURL(/\/purchases$/);
});

test('legacy invoice lines identify the current catalog name and mobile keeps both currencies', async ({ page }) => {
  const { tables } = await seedInvoices(page);
  tables.purchase_order_items[0].product_name_snapshot = null;
  await page.setViewportSize({ width: 390, height: 800 });
  await login(page);
  await page.goto(`/purchases/${invoiceId}`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Current catalog name: Test lamp' })).toBeVisible();
  await expect(dialog.getByRole('article').getByText('Unit price (SYP)', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('article').getByText('Line Total (SYP)', { exact: true })).toBeVisible();
});

test('Arabic narrow invoice form labels unit and line values and keeps close clear', async ({ page }, testInfo) => {
  await mockBusiness(page);
  await page.setViewportSize({ width: 320, height: 740 });
  await login(page);
  await page.goto('/purchases');
  await page.getByRole('button', { name: 'التبديل إلى العربية', exact: true }).click();
  await page.getByRole('button', { name: /فاتورة جديدة/ }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('سعر الوحدة (دولار)', { exact: true })).toBeVisible();
  await expect(dialog.getByText('الإجمالي الفرعي (ل.س)', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'إغلاق' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('purchase-form-ar-320.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('supplier pagination includes rows beyond the service limit', async ({ page }) => {
  await mockBusiness(page);
  const rows = Array.from({ length: 1005 }, (_, i) => ({
    id: `30000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    name: `Supplier ${i}`, contact_info: i === 1004 ? null : '555123',
    created_at: null,
  })).reverse();
  let pages = 0;
  await page.route('**/rest/v1/suppliers?**', async route => {
    pages++;
    const url = new URL(route.request().url());
    const cursor = /id\.lt\.([^)]+)/.exec(url.searchParams.get('or') ?? '')?.[1]
      ?? url.searchParams.get('id')?.replace(/^lt\./, '');
    const remaining = cursor ? rows.filter(row => row.id < cursor) : rows;
    await route.fulfill({ contentType: 'application/json',
      body: JSON.stringify(remaining.slice(0, Number(url.searchParams.get('limit') ?? 500))) });
  });
  await login(page);
  await page.goto('/purchases/suppliers');
  await expect(page.getByText('1005', { exact: true })).toBeVisible();
  await page.getByLabel('Search').fill('  Supplier 0  ');
  await expect(page.getByRole('heading', { name: 'Supplier 0', exact: true })).toBeVisible();
  expect(pages).toBeGreaterThanOrEqual(3);
});
