import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { test, expect } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';

for (const language of ['en', 'ar'] as const) {
  for (const width of [1280, 390]) {
    test(`inventory tasks and cart direction ${language} ${width}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(language => localStorage.setItem('i18nextLng', language), language);
      const { tables } = await mockBusiness(page, 'manager');
      const template = tables.products[0];
      for (let i = 1; i <= 24; i++) {
        const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><path fill="#c6a46a" d="M55 15h50l18 42H37z"/><path fill="#063d39" d="M76 57h8v37h22v8H54v-8h22z"/></svg>');
        tables.products.push({ ...template, id: randomUUID(), name: `Sample lamp ${String(i).padStart(2, '0')}`, sku: `SAMPLE-${i}`, image_url: image });
      }
      await login(page);
      await expect(page).toHaveURL(/\/$/);
      await page.goto('/inventory');
      await expect(page.locator('[data-product-card]')).toHaveCount(26);
      const visibleCards = async () => {
        const style = await page.addStyleTag({ content: '[data-product-card]{transform:none!important;opacity:1!important}' });
        const count = await page.locator('[data-product-grid]').evaluate(grid => {
          const top = grid.getBoundingClientRect().top;
          return Array.from(grid.querySelectorAll('[data-product-card]')).filter(card => {
            const r = card.getBoundingClientRect();
            return r.top >= top - 1 && r.bottom - top <= innerHeight - 80;
          }).length;
        });
        await style.evaluate(el => el.remove());
        return count;
      };
      const searchAndEdit = async () => {
        const start = Date.now();
        await page.locator('#inv-search').fill('Sample lamp 24');
        const card = page.locator('[data-product-card]').filter({ hasText: 'Sample lamp 24' });
        await card.getByRole('button', { name: language === 'ar' ? 'تعديل' : 'Edit', exact: true }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        const elapsedMs = Date.now() - start;
        await page.getByRole('dialog').getByRole('button', { name: language === 'ar' ? 'إغلاق' : 'Close', exact: true }).click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await page.locator('#inv-search').fill('');
        await expect(page.locator('[data-product-card]')).toHaveCount(26);
        await page.evaluate(() => window.scrollTo(0, 0));
        return elapsedMs;
      };
      const standard = { visibleCards: await visibleCards(), searchEditMs: await searchAndEdit() };
      let compact: typeof standard | null = null;
      if (width === 1280) {
        const style = await page.addStyleTag({ content: '[data-product-grid]{grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:8px!important}[data-product-image]{aspect-ratio:3/1!important}' });
        compact = { visibleCards: await visibleCards(), searchEditMs: await searchAndEdit() };
        await style.evaluate(el => el.remove());
      }
      await page.goto('/pos');
      const picturedProduct = page.getByRole('button', { name: /Sample lamp 01/ });
      await expect(picturedProduct.getByRole('img', { name: 'Sample lamp 01' })).toBeVisible();
      await expect(page.locator('img[src="/favicon.svg"]:visible').first()).toBeVisible();
      await expect.poll(() => picturedProduct.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
      await picturedProduct.locator('img').evaluate((img: HTMLImageElement) => img.decode());
      await expect(picturedProduct).toHaveCSS('opacity', '1');
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: `docs/ui-clarity-b09/pos-${language}-${width}.png`, animations: 'disabled' });
      await picturedProduct.click();
      const trigger = page.locator('[data-cart-trigger]');
      await trigger.click();
      const drawer = page.locator('[data-cart-drawer]');
      await expect(drawer).toBeVisible();
      await expect.poll(() => drawer.evaluate((el, language) => {
        const r = el.getBoundingClientRect();
        return Math.abs(language === 'ar' ? r.left : r.right - innerWidth);
      }, language)).toBeLessThanOrEqual(1);
      const side = await drawer.evaluate(el => {
        const r = el.getBoundingClientRect();
        return { left: Math.round(r.left), right: Math.round(r.right), viewport: innerWidth };
      });
      expect(Math.abs(language === 'ar' ? side.left : side.right - width)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: `docs/ui-clarity-b09/drawer-${language}-${width}.png` });
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
      await writeFile(`docs/ui-clarity-b09/layout-${language}-${width}.json`,
        JSON.stringify({ standard, compact, drawer: side }, null, 2));
    });
  }
}
