import type { Page } from '@playwright/test';
import { openEnglishLogin } from '../fixtures';
import { formatStoreDate } from '../../src/lib/store-day';

export const mockApp = async (
  page: Page,
  role: 'admin' | 'manager' | 'cashier' = 'admin',
  options: { active?: boolean; profileMissing?: boolean; getUserId?: () => string } = {},
) => {
  const getUser = () => ({
    id: options.getUserId?.() ?? '00000000-0000-4000-8000-000000000001',
    email: 'test@example.com', aud: 'authenticated', role: 'authenticated',
    app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {},
    created_at: '2026-11-04T00:00:00Z',
  });
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const getSession = () => {
    const user = getUser();
    const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
      sub: user.id, role: 'authenticated', aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600,
    })}.test-signature`;
    return { access_token: token, refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, user };
  };
  await page.route('**/auth/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/logout')) return route.fulfill({ status: 204 });
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(path.endsWith('/user') ? getUser() : getSession()),
    });
  });
  await page.route('**/rest/v1/**', route => {
    const url = new URL(route.request().url());
    const table = url.pathname.split('/').pop();
    const user = getUser();
    const data = table === 'profiles' ? options.profileMissing ? [] : [{
      ...user, display_name: 'Test User', role, is_active: options.active ?? true, updated_at: user.created_at,
    }] : table === 'sales_orders' ? [{
      id: 'sale-001', total_usd: 50, total_syp: 500000,
      order_date: formatStoreDate(), business_date: formatStoreDate(), created_at: new Date().toISOString(),
      status: 'completed', payment_method: 'cash',
    }] : [];
    const count = table === 'products' ? 3 : data.length;
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const limit = Number(url.searchParams.get('limit') ?? 1000);
    return route.fulfill({
      contentType: 'application/json', headers: {
        'content-range': `0-${Math.max(count - 1, 0)}/${count}`,
        'access-control-expose-headers': 'content-range',
      },
      body: route.request().method() === 'HEAD' ? '' : JSON.stringify(data.slice(offset, offset + limit)),
    });
  });
};

export const login = async (page: Page) => {
  await openEnglishLogin(page);
  await page.getByLabel(/email/i).fill('test@example.com');
  await page.getByLabel(/password/i).fill('password123');
  await page.getByRole('button', { name: /^login$/i }).click();
  // Wait for authentication to settle before a test navigates away.
  await Promise.any([
    page.waitForURL(url => url.pathname !== '/login'),
    page.getByRole('alert').waitFor({ state: 'visible' }),
  ]);
};
