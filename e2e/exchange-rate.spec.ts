import { test, expect } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness, PRODUCT_ID } from './helpers/mockBusiness';

test('saving the rate reprices existing stock and consignment products without rewriting invoices', async ({ page }) => {
  const { tables, requests } = await mockBusiness(page);
  const history = structuredClone(tables.sales_order_items);
  await login(page);
  await page.goto('/settings');
  await expect(page.locator('#er-rate')).toHaveValue('12500');
  await page.locator('#er-rate').fill('13000');
  await page.getByRole('button', { name: 'Save exchange rate', exact: true }).click();
  await page.getByRole('dialog', { name: 'Review exchange rate' }).getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('Exchange rate and prices for 2 products updated successfully', { exact: true })).toBeVisible();
  expect(requests.filter(request => request.table === 'save_settings_v2')).toHaveLength(1);
  expect(requests.some(request => request.table === 'settings' && request.method === 'POST')).toBe(false);
  expect(tables.products[0]).toMatchObject({ price_usd: 25, price_syp: 325000, cost_usd: 10, cost_syp: 130000, quantity: 3 });
  expect(tables.products[1]).toMatchObject({ price_usd: 40, price_syp: 520000, cost_usd: 20, cost_syp: 260000, quantity: 0, is_consignment: true });
  expect(tables.sales_order_items).toEqual(history);
  await page.goto('/inventory');
  await expect(page.getByText('325,000', { exact: true })).toBeVisible();
  await expect(page.getByText('520,000', { exact: true })).toBeVisible();
  await page.goto('/pos');
  await page.getByRole('button', { name: /Test lamp/ }).click();
  await page.getByRole('button', { name: 'Cart (1)', exact: true }).click();
  await page.getByRole('button', { name: 'SYP', exact: true }).click();
  await expect(page.locator(`[id="cp-value-${PRODUCT_ID}"]`)).toHaveValue('325000');
});

test('a rejected rate change keeps the saved rate and prices and allows retry', async ({ page }) => {
  const { tables } = await mockBusiness(page);
  let fail = true;
  await page.route('**/rest/v1/rpc/save_settings_v2', route => fail
    ? route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Price exceeds storage limit' }) })
    : route.fallback());
  await login(page);
  await page.goto('/settings');
  await expect(page.locator('#er-rate')).toHaveValue('12500');
  await page.locator('#er-rate').fill('13000');
  await page.getByRole('button', { name: 'Save exchange rate', exact: true }).click();
  await page.getByRole('dialog', { name: 'Review exchange rate' }).getByRole('button', { name: 'Confirm' }).click();
  await expect(page.locator('#main-content').getByRole('alert')).toHaveText('The settings could not be saved. Check the values and try again.');
  await expect(page.locator('#er-rate')).toHaveValue('13000');
  await expect(page.getByText('Currently saved exchange rate: 12500 SYP per USD', { exact: true })).toBeVisible();
  expect(tables.products[0].price_syp).toBe(312500);
  expect(tables.settings.find(row => row.key === 'exchange_rate')?.value).toBe('12500');
  fail = false;
  await page.getByRole('button', { name: 'Save exchange rate', exact: true }).click();
  await page.getByRole('dialog', { name: 'Review exchange rate' }).getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText('Currently saved exchange rate: 13000 SYP per USD', { exact: true })).toBeVisible();
  await expect(page.locator('#main-content').getByRole('alert')).toHaveCount(0);
  expect(tables.products[0].price_syp).toBe(325000);
});

test('an open cashier cart derives its SYP price from USD when only the rate changes', async ({ page }) => {
  await page.clock.install();
  const { tables } = await mockBusiness(page, 'cashier');
  await login(page);
  await page.getByRole('button', { name: /Test lamp/ }).click();
  await page.getByRole('button', { name: 'Cart (1)', exact: true }).click();
  await page.getByRole('button', { name: 'SYP', exact: true }).click();
  const price = page.locator(`[id="cp-value-${PRODUCT_ID}"]`);
  await expect(price).toHaveValue('312500');
  tables.settings.find(row => row.key === 'exchange_rate')!.value = '13000';
  // Deliberately leave the stored SYP value stale: it is not the display source.
  expect(tables.products[0].price_syp).toBe(312500);
  await page.clock.fastForward(31_000);
  await expect(price).toHaveValue('325000');
  // The fake clock can pause animation frames used by Playwright's stability check.
  await page.getByRole('button', { name: 'Complete Sale', exact: true }).click({ force: true });
  await expect(page.getByText('Sale completed successfully!', { exact: true })).toBeVisible();
  expect(tables.sales_order_items.at(-1)).toMatchObject({ unit_price_usd: 25, unit_price_syp: 325000, quantity: 1 });
});

test('inventory displays USD times the saved rate even if product SYP fields are stale', async ({ page }) => {
  await page.clock.install();
  const { tables } = await mockBusiness(page);
  tables.settings.find(row => row.key === 'exchange_rate')!.value = '146';
  await login(page);
  await page.goto('/inventory');
  await expect(page.getByText('3,650', { exact: true })).toBeVisible();
  await expect(page.getByText('1,460', { exact: true })).toBeVisible();
  await expect(page.getByText('5,840', { exact: true })).toBeVisible();
  await expect(page.getByText('312,500', { exact: true })).toHaveCount(0);
  tables.settings.find(row => row.key === 'exchange_rate')!.value = '150';
  await page.clock.fastForward(31_000);
  await expect(page.getByText('3,750', { exact: true })).toBeVisible();
  await expect(page.getByText('6,000', { exact: true })).toBeVisible();
  expect(tables.products[0].price_usd).toBe(25);
  expect(tables.products[0].price_syp).toBe(312500);
});
