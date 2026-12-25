import { test, expect } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';

for (const language of ['ar', 'en'] as const) {
  test(`search controls follow the reading direction in ${language}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await mockBusiness(page);
    await login(page);
    if (language === 'ar') {
      await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    }
    for (const [route, selector] of [
      ['/sales', '#sales-search'], ['/returns', '#returns-search'],
      ['/purchases', '#inv-search'], ['/purchases/suppliers', '#sup-search'],
      ['/consignment', 'input[aria-label]'],
    ]) {
      await page.goto(route);
      const input = page.locator(selector).first();
      await expect(input).toBeVisible();
      const layout = await input.evaluate(element => {
        const icon = element.parentElement?.querySelector('[aria-hidden="true"]');
        if (!icon) throw new Error('Search icon missing');
        const a = element.getBoundingClientRect();
        const b = icon.getBoundingClientRect();
        const style = getComputedStyle(element);
        return { direction: style.direction, padding: parseFloat(style.paddingInlineStart),
          iconWidth: b.width, iconOnStart: style.direction === 'rtl'
            ? b.right <= a.right + 1 && b.left > a.left + a.width / 2
            : b.left >= a.left - 1 && b.right < a.left + a.width / 2 };
      });
      expect(layout.direction).toBe(language === 'ar' ? 'rtl' : 'ltr');
      expect(layout.iconOnStart).toBe(true);
      expect(layout.padding).toBeGreaterThanOrEqual(layout.iconWidth);
    }
  });
}

for (const width of [320, 1280]) {
  test(`long profile and navigation remain within the viewport at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockBusiness(page);
    const name = 'اسم طويل لاختبار التفاف النصوص في تفاصيل الحساب الشخصي على شاشات الهاتف '.repeat(3);
    await page.route('**/rest/v1/profiles*', route => route.fulfill({
      contentType: 'application/json', body: JSON.stringify([{
        id: '00000000-0000-4000-8000-000000000001', email: 'test@example.com',
        display_name: name, role: 'admin', is_active: true,
        created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
      }]),
    }));
    await login(page);
    await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
    await page.goto('/profile');
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    if (width === 320) {
      const menu = page.getByRole('button', { name: 'فتح قائمة التنقل' });
      await menu.click();
      await expect(page.locator('#mobile-navigation')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('#mobile-navigation')).toHaveCount(0);
      await expect(menu).toBeFocused();
    }
  });
}

test('Arabic account dialog keeps its close control clear and restores focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBusiness(page);
  await login(page);
  await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
  await page.goto('/admin/users');
  const opener = page.getByRole('button', { name: /إضافة مستخدم/ });
  await opener.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const close = dialog.getByRole('button', { name: 'إغلاق' });
  const layout = await dialog.evaluate(element => {
    const heading = element.querySelector('h2')!;
    const range = document.createRange();
    range.selectNodeContents(heading);
    const text = range.getBoundingClientRect();
    const button = element.querySelector('button[aria-label]')!.getBoundingClientRect();
    return { separated: text.left >= button.right || text.right <= button.left ||
      text.top >= button.bottom || text.bottom <= button.top };
  });
  expect(layout.separated).toBe(true);
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('purchase status filters remain visible at 320px in Arabic', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await mockBusiness(page);
  await login(page);
  await page.getByRole('button', { name: 'التبديل إلى العربية' }).click();
  await page.goto('/purchases');
  const cancelled = page.getByRole('button', { name: /ملغي/ });
  await expect(cancelled).toBeVisible();
  const box = await cancelled.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);
  await cancelled.click();
  await expect(cancelled).toHaveAttribute('aria-pressed', 'true');
});
