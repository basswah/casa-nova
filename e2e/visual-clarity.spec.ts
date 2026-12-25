import { mkdir, writeFile } from 'node:fs/promises';
import { test, expect, type Locator, type Page } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';

const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map(v => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const measureText = async (page: Page, locator: Locator) => {
  await locator.scrollIntoViewIfNeeded();
  const info = await locator.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = style.color;
    ctx.fillRect(0, 0, 1, 1);
    const color = Array.from(ctx.getImageData(0, 0, 1, 1).data);
    (element as HTMLElement).style.webkitTextFillColor = 'transparent';
    return { color, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
  });
  let screenshot: Buffer;
  try { screenshot = await page.screenshot({ animations: 'disabled' }); }
  finally { await locator.evaluate(element => { (element as HTMLElement).style.webkitTextFillColor = ''; }); }
  const backgrounds = await page.evaluate(async ({ image, rect }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${image}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return [0.1, 0.5, 0.9].map(f => {
      const x = Math.max(0, Math.min(img.width - 1, Math.floor(rect.x + rect.width * f)));
      const y = Math.max(0, Math.min(img.height - 1, Math.floor(rect.y + rect.height / 2)));
      return Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3);
    });
  }, { image: screenshot.toString('base64'), rect: info.rect });
  const ratios = backgrounds.map(bg => {
    const alpha = info.color[3] / 255;
    const fg = bg.map((v, i) => info.color[i] * alpha + v * (1 - alpha));
    const a = luminance(fg), b = luminance(bg);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  return { ratio: Math.round(Math.min(...ratios) * 100) / 100, foreground: info.color, backgrounds };
};

for (const language of ['en', 'ar'] as const) {
  for (const theme of ['dark', 'light'] as const) {
    test(`composed text contrast and layouts ${language} ${theme}`, async ({ page }) => {
      test.setTimeout(180_000);
      const phase = process.env.B09_BASELINE ? 'baseline' : 'final';
      const directory = 'docs/ui-clarity-b09';
      await mkdir(directory, { recursive: true });
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(({ language, theme }) => {
        localStorage.setItem('i18nextLng', language);
        localStorage.setItem('theme', theme);
      }, { language, theme });
      await mockBusiness(page, 'manager');
      await page.route('**/rest/v1/rpc/get_sales_report', route => route.fulfill({
        contentType: 'application/json', body: JSON.stringify({
          sales_summary: { total_sales_usd: 90, total_sales_syp: 1125000, transaction_count: 2 },
          profit_summary: { profit_usd: 20, cost_coverage_ratio: 1, profit_syp: 10000, syp_coverage_ratio: 1 }, return_activity: { line_count: 0, unknown_count: 0, refund_usd: null, refund_syp: null },
          top_products: [{ product_id: 'p1', product_name: 'Test lamp', sku: 'LAMP-001', quantity_sold: 2,
            total_usd: 50, total_syp: 625000, profit_usd: 10, profit_coverage_ratio: 1, profit_syp: 10000 }],
        }),
      }));
      await login(page);
      await expect(page).toHaveURL(/\/$/);
      await page.goto('/reports');
      await expect(page.locator('[data-contrast="sales-caption"]')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: `${directory}/${phase}-reports-${language}-${theme}.png`, fullPage: true });
      const results: Record<string, Awaited<ReturnType<typeof measureText>>> = {};
      for (const name of ['sales-caption', 'sales-count', 'profit-caption', 'top-secondary', 'top-syp']) {
        results[name] = await measureText(page, page.locator(`[data-contrast="${name}"]`).first());
      }
      await page.goto('/inventory');
      await expect(page.locator('[data-product-card]').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: `${directory}/${phase}-inventory-${language}-${theme}.png`, fullPage: true });
      for (const name of ['stock-label', 'price-label', 'cost-value']) {
        results[name] = await measureText(page, page.locator(`[data-contrast="${name}"]`).first());
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `${directory}/${phase}-mobile-${language}-${theme}.png`, fullPage: true });
      await page.goto('/reports');
      await expect(page.locator('[data-contrast="sales-caption"]')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: `${directory}/${phase}-reports-mobile-${language}-${theme}.png`, fullPage: true });
      await page.setViewportSize({ width: 768, height: 1024 });
      await page.screenshot({ path: `${directory}/${phase}-reports-tablet-${language}-${theme}.png`, fullPage: true });
      await page.goto('/inventory');
      await expect(page.locator('[data-product-card]').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: `${directory}/${phase}-inventory-tablet-${language}-${theme}.png`, fullPage: true });
      await writeFile(`${directory}/${phase}-contrast-${language}-${theme}.json`, JSON.stringify(results, null, 2));
      if (!process.env.B09_BASELINE) {
        for (const [name, result] of Object.entries(results)) expect(result.ratio, name).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
}
