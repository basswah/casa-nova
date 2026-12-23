import { test, expect } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';

test('a closed tab restores the same sale ID in another tab', async ({ page, context }) => {
  await mockBusiness(page, 'cashier');
  const ids: string[] = [];
  await page.route('**/rest/v1/rpc/complete_sale_v3', route => {
    ids.push(String(route.request().postDataJSON().p_operation_id));
    return route.abort('failed');
  });
  await page.route('**/rest/v1/rpc/get_operation_status', route => route.fulfill({
    contentType: 'application/json', body: JSON.stringify({ found: false }),
  }));
  await login(page);
  await expect(page).toHaveURL(/\/pos$/);
  await expect(page.getByRole('heading', { name: 'Point of Sale' })).toBeVisible();
  await page.getByRole('button', { name: /Test lamp/ }).click();
  await page.getByRole('button', { name: 'Cart (1)', exact: true }).click();
  await page.getByRole('button', { name: 'Complete Sale', exact: true }).click();
  await expect(page.getByText('Sale result is not confirmed yet. Retry with the same operation.')).toBeVisible();
  const saved = await page.evaluate(async () => new Promise<unknown[]>((resolve, reject) => {
    const request = indexedDB.open('casa-nova-pending');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const read = request.result.transaction('operations').objectStore('operations').getAll();
      read.onsuccess = () => { resolve(read.result); request.result.close(); };
      read.onerror = () => reject(read.error);
    };
  }));
  expect(saved).toHaveLength(1);
  await page.close();

  const restored = await context.newPage();
  await mockBusiness(restored, 'cashier');
  await restored.route('**/rest/v1/rpc/get_operation_status', route => route.fulfill({
    contentType: 'application/json', body: JSON.stringify({ found: false }),
  }));
  await restored.route('**/rest/v1/rpc/complete_sale_v3', route => {
    ids.push(String(route.request().postDataJSON().p_operation_id));
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, order_id: 'sale-1' }) });
  });
  await restored.goto('/pos');
  await expect(restored.getByRole('heading', { name: 'Point of Sale' })).toBeVisible();
  await expect(restored.getByText('Unconfirmed operation · Sale')).toBeVisible({ timeout: 30000 });
  await restored.getByRole('button', { name: 'Check / retry' }).click();
  await expect(restored.getByText('Operation confirmed.')).toBeVisible();
  expect(ids).toHaveLength(2);
  expect(ids[1]).toBe(ids[0]);
});

test('remote logout failure clears the local session across reload', async ({ page }) => {
  await mockBusiness(page, 'manager');
  let logoutRequests = 0;
  await page.route('**/auth/v1/logout*', route => {
    logoutRequests++;
    return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Unavailable' }) });
  });
  await login(page);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await expect.poll(() => logoutRequests).toBeGreaterThan(0);
  await expect(page.getByLabel(/email/i)).toBeVisible();
  await expect(page.getByText('Signed out on this device. Remote session revocation could not be confirmed.')).toBeVisible({ timeout: 30000 });
  await page.reload();
  await expect(page.getByLabel(/email/i)).toBeVisible();
  await expect(page.getByText('Signed out on this device. Remote session revocation could not be confirmed.')).toBeVisible();
  await page.goto('/profile');
  await expect(page.getByLabel(/email/i)).toBeVisible();
});

test('signing out in one tab closes the protected view in another', async ({ page, context }) => {
  await mockBusiness(page, 'manager');
  await login(page);
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  const second = await context.newPage();
  await mockBusiness(second, 'manager');
  await second.goto('/profile');
  await expect(second.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await expect(second.getByLabel(/email/i)).toBeVisible();
  await second.reload();
  await expect(second.getByLabel(/email/i)).toBeVisible();
});
