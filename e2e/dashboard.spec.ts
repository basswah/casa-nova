import { test, expect } from '@playwright/test';
import { login, mockApp } from './helpers/mockApp';

test('loads dashboard totals after login and restores the session on reload', async ({ page }) => {
  await mockApp(page);
  await login(page);
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await expect(page.getByText('$50.00', { exact: true })).toHaveCount(2);
  await expect(page.getByText('500,000 SYP', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
});

test('shows dashboard errors and recovers through retry', async ({ page }) => {
  await mockApp(page);
  let fail = true;
  await page.route('**/rest/v1/products?**', route => fail
    ? route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: 'Forbidden' }) })
    : route.fallback());
  await login(page);
  await expect(page.getByRole('alert')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
});

test('fits the dashboard on a mobile screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockApp(page);
  await login(page);
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('redirects a cashier to POS and blocks direct dashboard access', async ({ page }) => {
  await mockApp(page, 'cashier');
  await login(page);
  await expect(page).toHaveURL(/\/pos$/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/pos$/);
  await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0);
});
