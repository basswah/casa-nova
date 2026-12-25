import { test, expect } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';

test('mobile account list loads another page and retries review reads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBusiness(page, 'admin');
  let reviewRequests = 0;
  const profile = (id: string, name: string) => ({
    id, email: name + '@example.com', display_name: name, role: 'cashier',
    is_active: true, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  });
  await page.route('**/functions/v1/manage-users/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/reconciliations')) {
      reviewRequests++;
      return route.fulfill({ status: reviewRequests === 1 ? 503 : 200,
        contentType: 'application/json', body: reviewRequests === 1 ? '{"error":"Unavailable"}' : '[]' });
    }
    const pageNumber = Number(url.searchParams.get('page'));
    const p = profile('00000000-0000-4000-8000-00000000000' + pageNumber, 'Staff' + pageNumber);
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      users: [{ id: p.id, email: p.email, createdAt: p.created_at, lastSignIn: null, profile: p }],
      nextPage: pageNumber === 1 ? 2 : null,
    }) });
  });
  await login(page);
  await page.goto('/admin/users');
  await expect(page.getByRole('article').getByText('Staff1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.getByRole('article').getByText('Staff2', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText('No outstanding account reviews.')).toBeVisible();
});

test('logout and login again keep a single active auth client', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', message => {
    if (/multiple.*(go ?true|auth).*client|multiple.*client.*instance/i.test(message.text())) warnings.push(message.text());
  });
  await mockBusiness(page, 'manager');
  await login(page);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await expect(page.getByLabel(/email/i)).toBeVisible();
  await login(page);
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  expect(warnings).toEqual([]);
});

