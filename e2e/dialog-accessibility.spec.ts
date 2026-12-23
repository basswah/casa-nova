import { test, expect } from '@playwright/test';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';

for (const width of [320, 390]) {
  for (const language of ['en', 'ar'] as const) {
    for (const theme of ['light', 'dark'] as const) {
      test(`dialogs and mobile controls at ${width}px, ${language}, ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await page.addInitScript(value => localStorage.setItem('theme', value), theme);
        const { tables } = await mockBusiness(page);
        tables.products[0].name = 'LongProductNameForResponsiveInventory'.repeat(4);
        await login(page);
        await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
        await page.goto('/inventory');
        if (language === 'ar') await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
        await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
        const search = page.locator('#inv-search');
        await search.fill('?');
        await expect(page.locator('dialog[open]')).toHaveCount(0);
        await search.fill('');
        const nav = page.locator('button[aria-controls="mobile-navigation"]');
        await nav.click();
        await expect(nav).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Escape');
        await expect(nav).toBeFocused();
        await expect(nav).toHaveAttribute('aria-expanded', 'false');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        const addProduct = page.getByRole('button', { name: language === 'ar' ? '+ إضافة منتج' : '+ Add Product', exact: true });
        await expect(addProduct).toBeInViewport({ ratio: 1 });
        await page.goto('/purchases');
        const returns = page.getByRole('button', { name: language === 'ar' ? 'المرتجعات' : 'Returns', exact: true });
        await expect(returns).toBeVisible();
        await expect.poll(() => returns.evaluate(element => {
          const rect = element.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= window.innerWidth;
        })).toBe(true);
        await page.getByRole('button', { name: language === 'ar' ? '+ فاتورة جديدة' : '+ New Invoice' }).first().click();
        const outer = page.locator('dialog[open]');
        await expect(outer).toHaveCount(1);
        const add = outer.getByRole('button', { name: language === 'ar' ? 'جديد' : 'New', exact: true });
        await add.click();
        await expect(page.locator('dialog[open]')).toHaveCount(2);
        const inner = page.locator('dialog[open]').last();
        await expect(inner.locator('#new-product-name')).toBeFocused();
        await expect(inner.locator('#new-product-cost')).toHaveAccessibleName(/.+/);
        await page.keyboard.press('Shift+Tab');
        await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('dialog[open]'))).toBe(true);
        await page.keyboard.press('Tab');
        await page.keyboard.press('Escape');
        await expect(page.locator('dialog[open]')).toHaveCount(1);
        await expect(add).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.locator('dialog[open]')).toHaveCount(0);
      });
    }
  }
}
