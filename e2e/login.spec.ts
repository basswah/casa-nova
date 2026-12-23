import { test, expect } from './fixtures';
import { openEnglishLogin } from './fixtures';
import { login, mockApp } from './helpers/mockApp';

test.describe('Login Page', () => {
  test('shows login form when not authenticated', async ({ page }) => {
    await openEnglishLogin(page);
    await expect(page.getByRole('heading', { name: /casa nova pos/i })).toBeVisible();
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByLabel(/password/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /login/i })).toBeVisible();
  });

  test('shows hint text', async ({ page }) => {
    await openEnglishLogin(page);
    await expect(page.getByText(/store account/i)).toBeVisible();
  });

  test('requires email and password', async ({ page }) => {
    await openEnglishLogin(page);
    await page.getByRole('button', { name: /login/i }).click();
    const emailInput = page.getByLabel(/email/i);
    await expect(emailInput).toHaveAttribute('required', '');
  });

  test('enables login on a direct visit and displays an authentication error', async ({ page }) => {
    await page.route('**/auth/v1/token?grant_type=password', route => route.fulfill({
      status: 400, contentType: 'application/json',
      body: JSON.stringify({ code: 'invalid_credentials', message: 'Invalid login credentials' }),
    }));
    await openEnglishLogin(page);
    const button = page.getByRole('button', { name: /^login$/i });
    await expect(button).toBeEnabled();
    await page.getByLabel(/email/i).fill('test@example.com');
    await page.getByLabel(/password/i).fill('wrong-password');
    await button.click();
    await expect(page.getByRole('alert')).toContainText('Incorrect email or password.');
    await expect(button).toBeEnabled();
    await expect(page).toHaveURL(/\/login/);
  });

  test('switches the login form to Arabic without submitting it', async ({ page }) => {
    await openEnglishLogin(page);
    await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('button', { name: 'تسجيل الدخول', exact: true })).toBeEnabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByLabel('البريد الإلكتروني')).toHaveAttribute('dir', 'ltr');
  });

  test('redirects unauthenticated user from / to /login', async ({ page }) => {
    await page.goto('/');
    await page.waitForURL('**/login');
    await expect(page).toHaveURL(/\/login/);
  });

  test('explains why a disabled account cannot enter', async ({ page }) => {
    await mockApp(page, 'admin', { active: false });
    await login(page);
    await expect(page.getByRole('alert')).toContainText('Your account is disabled');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('explains when a store profile is missing', async ({ page }) => {
    await mockApp(page, 'admin', { profileMissing: true });
    await login(page);
    await expect(page.getByRole('alert')).toContainText('Your account has no store profile');
  });

  test('recovers when the permissions service becomes available again', async ({ page }) => {
    await mockApp(page);
    let fail = true;
    await page.route('**/rest/v1/profiles?**', route => fail
      ? route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ message: 'Forbidden' }) })
      : route.fallback());
    await login(page);
    await expect(page.getByRole('alert')).toContainText('Unable to load your account permissions');
    fail = false;
    // A focus/interval refetch may recover before the retry click is dispatched.
    await Promise.any([
      page.getByRole('button', { name: 'Retry', exact: true }).click({ timeout: 2000 }),
      page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor({ state: 'visible' }),
    ]);
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  });
});
