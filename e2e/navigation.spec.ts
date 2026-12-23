import { test, expect } from './fixtures';
import { login, mockApp } from './helpers/mockApp';

test.describe('Navigation', () => {
  test('nav links are visible when authenticated', async ({ page }) => {
    await mockApp(page);
    await login(page);
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Inventory', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
  });

  test('theme switcher toggles theme', async ({ page }) => {
    await mockApp(page);
    await login(page);

    const themeBtn = page.getByRole('button', { name: /switch to/i });
    await expect(themeBtn).toBeVisible();
    const initialTheme = await page.evaluate(() => document.documentElement.dataset.theme);
    await themeBtn.click();
    const newTheme = await page.evaluate(() => document.documentElement.dataset.theme);
    expect(newTheme).not.toBe(initialTheme);
  });

  test('language switcher toggles language', async ({ page }) => {
    await page.goto('/login');

    const langBtn = page.getByRole('button', { name: /التبديل إلى العربية|Switch to English/ });
    await expect(langBtn).toBeVisible();
    const initialText = await langBtn.textContent();
    await langBtn.click();
    const newText = await langBtn.textContent();
    expect(newText).not.toBe(initialText);
  });
});
