import { test, expect } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';

test('dashboard low-stock indicator opens the matching inventory filter', async ({ page }, testInfo) => {
  await mockBusiness(page);
  await login(page);
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('dashboard-desktop.png'), fullPage: true });
  await page.getByRole('link', { name: /Low Stock/i }).click();
  await expect(page).toHaveURL(/\/inventory\?stock=low$/);
  await expect(page.getByRole('button', { name: 'Clear low-stock filter' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear low-stock filter' }).click();
  await expect(page.getByRole('button', { name: 'Clear low-stock filter' })).toHaveCount(0);
});

test('today sales opens the store-day details and can clear the date filter', async ({ page }) => {
  await mockBusiness(page);
  await login(page);
  await page.getByRole('link', { name: /Today Sales \(USD\)/ }).click();
  await expect(page).toHaveURL(/\/sales\?date=\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByText(/Store date:/)).toBeVisible();
  await page.getByRole('button', { name: 'Clear date filter' }).click();
  await expect(page).toHaveURL(/\/sales$/);
});

test('inventory search trims input and Escape clears it', async ({ page }) => {
  await mockBusiness(page);
  await login(page);
  await page.goto('/inventory');
  const search = page.getByRole('textbox', { name: 'Search products' });
  await search.fill('  Test lamp  ');
  await expect(page.getByText('Test lamp', { exact: true })).toBeVisible();
  await search.press('Escape');
  await expect(search).toHaveValue('');
});

test('archive filter counts use archived products and retail value retains cents', async ({ page }) => {
  const { tables } = await mockBusiness(page);
  tables.products[0].price_usd = 25.25;
  tables.products.push({ ...tables.products[0], id: '10000000-0000-4000-8000-000000000099',
    name: 'Archived lamp', archived_at: new Date().toISOString() });
  await login(page);
  await page.goto('/inventory');
  await expect(page.getByText('$75.75', { exact: true })).toBeVisible();
  await expect(page.getByText('$30.00', { exact: true })).toBeVisible();
  await expect(page.getByText('Active stock retail value (USD, excluding consignment)')).toBeVisible();
  await expect(page.getByText('Active stock purchase cost (USD, excluding consignment)')).toBeVisible();
  await page.getByRole('button', { name: 'Show archived' }).click();
  await expect(page.getByRole('button', { name: /^All\s*1$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Consignment\s*0$/ })).toBeVisible();
  await expect(page.getByText('Archived lamp', { exact: true })).toBeVisible();
});

test('closing a new product form preserves the draft until discarded', async ({ page }, testInfo) => {
  await mockBusiness(page);
  await login(page);
  await page.goto('/inventory');
  const add = page.getByRole('button', { name: '+ Add Product', exact: true });
  await add.click();
  await page.locator('#pf-name').fill('Draft lamp');
  await page.screenshot({ path: testInfo.outputPath('product-draft.png'), fullPage: true });
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await add.click();
  await expect(page.locator('#pf-name')).toHaveValue('Draft lamp');
  await page.reload();
  await add.click();
  await expect(page.locator('#pf-name')).toHaveValue('Draft lamp');
  await page.getByRole('button', { name: 'Discard draft' }).click();
  await expect(page.locator('#pf-name')).toHaveValue('');
});

test('Arabic product validation explains the required positive price', async ({ page }) => {
  await mockBusiness(page);
  await login(page);
  await page.goto('/inventory');
  await page.getByRole('button', { name: 'التبديل إلى العربية', exact: true }).click();
  await page.getByRole('button', { name: /إضافة منتج/ }).first().click();
  await page.locator('#pf-name').fill('مصباح');
  await page.locator('#pf-price-usd').fill('0');
  await page.getByRole('dialog').locator('button[type="submit"]').click();
  await expect(page.getByRole('alert')).toHaveText('أدخل سعرًا أكبر من صفر.');
});

test('category read failure offers retry without claiming there are no categories', async ({ page }) => {
  await mockBusiness(page);
  let fail = true;
  await page.route('**/rest/v1/categories?**', route => fail
    ? route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"Forbidden"}' })
    : route.fallback());
  await login(page);
  await page.goto('/inventory');
  await page.getByRole('button', { name: 'Manage Categories' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByText('No categories yet')).toHaveCount(0);
  fail = false;
  await dialog.getByRole('button', { name: 'Retry' }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('mobile Arabic POS displays long product names and translated cart guidance', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { tables } = await mockBusiness(page);
  const name = 'مصباح طويل الاسم للاختبار في شاشة نقطة البيع على الهاتف';
  tables.products[0].name = name;
  await login(page);
  await page.goto('/pos');
  await page.getByRole('button', { name: 'التبديل إلى العربية', exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('pos-arabic-mobile.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.locator('[data-cart-trigger]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
