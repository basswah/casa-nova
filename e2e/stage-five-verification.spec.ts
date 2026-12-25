import { test, expect } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';

test('inspect report period, historical values and mobile layout', async ({ page }) => {
  await mockBusiness(page, 'manager');
  await page.route('**/rest/v1/rpc/get_sales_report', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      sales_summary: { total_sales_usd: 90, total_sales_syp: 1125000, transaction_count: 2 },
      profit_summary: { profit_usd: 40, profit_syp: 500000, cost_coverage_ratio: 1, syp_coverage_ratio: 1 },
      return_activity: { line_count: 1, unknown_count: 0, refund_usd: 25, refund_syp: 312500 },
      top_products: [{ product_id: 'lamp', product_name: 'Test lamp', sku: 'LAMP-001', quantity_sold: 2,
        total_usd: 50, total_syp: 625000, profit_usd: 30, profit_syp: 375000,
        profit_coverage_ratio: 1, syp_coverage_ratio: 1 }],
    }),
  }));
  await login(page);
  await page.goto('/reports');
  await expect(page.getByText('Returns by return date')).toBeVisible();
  await page.getByRole('button', { name: 'Custom', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Start date').fill('2025-02-10');
  await dialog.getByLabel('End date').fill('2025-03-04');
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page).toHaveURL(/start=2025-02-10&end=2025-03-04/);
  await page.reload();
  await expect(page.getByText('2025-02-10 – 2025-03-04')).toBeVisible();
  await page.screenshot({ path: 'test-results/stage-five-reports-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Custom', exact: true }).click();
  await expect(dialog.getByLabel('Start date')).toHaveValue('2025-02-10');
  await page.screenshot({ path: 'test-results/stage-five-period-mobile.png' });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.screenshot({ path: 'test-results/stage-five-reports-mobile.png', fullPage: true });
});

test('inspect consignment settlement amounts and mobile details', async ({ page }) => {
  await mockBusiness(page, 'manager');
  await login(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/consignment');
  await page.getByRole('button', { name: /Test supplier/ }).click();
  await expect(page.getByText('VASE-001').filter({ visible: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/stage-five-consignment-mobile.png', fullPage: true });
  await page.getByRole('button', { name: /Settle All/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.screenshot({ path: 'test-results/stage-five-settlement-review.png' });
});
