import { mkdir, writeFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';
import en from '../src/i18n/locales/en.json' with { type: 'json' };

// Opt-in exploratory audit. The regular E2E suite remains lightweight.
test.skip(!process.env.UI_AUDIT, 'Run with UI_AUDIT=1');
const auditDirectory = process.env.UI_AUDIT_OUTPUT ?? 'docs/ui-expanded-2026-12-21';

const routes = ['/', '/pos', '/inventory', '/purchases', '/purchases/suppliers',
  '/sales', '/returns', '/consignment', '/reports', '/settings', '/admin/users', '/profile'];
const label = (key: string) => key.split('.').reduce<unknown>((value, part) =>
  (value as Record<string, unknown>)[part], en) as string;

const mockAuditBusiness = async (page: Page, role: 'admin' | 'manager' | 'cashier' = 'admin') => {
  await mockBusiness(page, role);
  await page.route('**/rest/v1/consignment_settlement_adjustments?*', route => route.fulfill({
    contentType: 'application/json',
    headers: { 'content-range': '*/0', 'access-control-expose-headers': 'content-range' },
    body: '[]',
  }));
};

const inspect = async (page: Page) => page.evaluate(() => {
  const visible = (el: Element) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  };
  const name = (el: Element) => {
    const labelled = el.getAttribute('aria-labelledby')?.split(/\s+/)
      .map(id => document.getElementById(id)?.textContent ?? '').join(' ').trim();
    const input = el as HTMLInputElement;
    return labelled || el.getAttribute('aria-label')?.trim() || Array.from(input.labels ?? [])
      .map(item => item.textContent?.trim() ?? '').join(' ').trim()
      || (el.tagName === 'BUTTON' || el.tagName === 'A' ? el.textContent?.trim() : '')
      || el.getAttribute('title')?.trim() || '';
  };
  const controls = Array.from(document.querySelectorAll('button, input:not([type="hidden"]), select, textarea, a[href], [role="button"]'))
    .filter(visible).map(el => {
      const rect = el.getBoundingClientRect();
      return { tag: el.tagName.toLowerCase(), name: name(el).slice(0, 100),
        type: el.getAttribute('type'), width: Math.round(rect.width), height: Math.round(rect.height),
        disabled: el.hasAttribute('disabled') };
    });
  return {
    lang: document.documentElement.lang, dir: document.documentElement.dir,
    theme: document.documentElement.dataset.theme,
    viewport: innerWidth, documentWidth: document.documentElement.scrollWidth,
    headings: Array.from(document.querySelectorAll('h1,h2,h3')).filter(visible).map(el => el.textContent?.trim()),
    dialogs: document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open]').length,
    controls, unnamed: controls.filter(control => !control.name),
  };
});

const interactionState = async (page: Page) => page.evaluate(() => {
  const active = document.activeElement;
  const overlays = Array.from(document.querySelectorAll('.fixed.inset-0, [role="dialog"], [role="alertdialog"]'))
    .filter(el => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    });
  return {
    active: active?.outerHTML.slice(0, 350),
    overlays: overlays.map(el => ({
      role: el.getAttribute('role'),
      text: el.textContent?.trim().slice(0, 180),
    })),
  };
});

for (const role of ['admin', 'manager', 'cashier'] as const) {
  test(`expanded UI role audit ${role}`, async ({ page }) => {
    test.setTimeout(300_000);
    await mockAuditBusiness(page, role);
    await login(page);
    const home = role === 'cashier' ? '/pos' : '/';
    await expect.poll(() => new URL(page.url()).pathname).toBe(home);
    const results: { route: string; expected: string; actual: string }[] = [];
    for (const route of routes) {
      const allowed = route === '/settings'
        ? role !== 'cashier'
        : route === '/admin/users' ? role === 'admin'
        : ['/pos', '/sales', '/returns', '/profile'].includes(route) || role !== 'cashier';
      const expected = allowed ? route : home;
      await page.goto(route);
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 60_000 }).toBe(expected);
      await expect(page.locator('main h1, main h2').first()).toBeVisible({ timeout: 60_000 });
      results.push({ route, expected, actual: new URL(page.url()).pathname });
    }
    await mkdir(auditDirectory, { recursive: true });
    await writeFile(`${auditDirectory}/roles-${role}.json`, JSON.stringify(results, null, 2));
  });
}

test('expanded UI nested invoice and search states', async ({ page }) => {
  test.setTimeout(180_000);
  await mockAuditBusiness(page);
  await login(page);
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/inventory');
  await page.locator('#inv-search').fill('zzzz-no-match');
  const clearSearch = page.getByLabel(label('pos.clearSearch'), { exact: true });
  await expect(clearSearch).toBeVisible();
  const search = await inspect(page);
  await clearSearch.click();
  await expect(page.locator('#inv-search')).toHaveValue('');
  await page.goto('/purchases');
  await page.getByRole('button', { name: label('purchases.addInvoice') }).first().click();
  await page.getByRole('button', { name: /^New$/ }).first().click();
  await expect(page.getByRole('heading', { name: /Add New Product/i })).toBeVisible();
  const nested = await inspect(page);
  const before = await interactionState(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const after = await interactionState(page);
  await mkdir(auditDirectory, { recursive: true });
  await writeFile(`${auditDirectory}/nested-and-search.json`,
    JSON.stringify({ search, nested, before, after }, null, 2));
});

test('expanded UI inventory network error state', async ({ page }) => {
  test.setTimeout(180_000);
  await mockAuditBusiness(page);
  await page.route('**/rest/v1/rpc/manager_product_data', route => route.fulfill({
    status: 400, contentType: 'application/json',
    body: JSON.stringify({ message: 'Simulated catalog error', code: 'TEST' }),
  }));
  await login(page);
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/inventory');
  await expect(page.getByRole('alert').getByRole('button', { name: 'Retry' })).toBeVisible({ timeout: 60_000 });
  const error = await inspect(page);
  await mkdir(auditDirectory, { recursive: true });
  await writeFile(`${auditDirectory}/inventory-error.json`, JSON.stringify(error, null, 2));
});

test('expanded UI settings validation and consignment disclosure', async ({ page }) => {
  test.setTimeout(180_000);
  await mockAuditBusiness(page);
  await page.route('**/rest/v1/rpc/get_consignment_sale_items_page', route => route.fulfill({
    contentType: 'application/json',
    headers: { 'content-range': '0-0/1', 'access-control-expose-headers': 'content-range' },
    body: JSON.stringify([{
      id: 'audit-item', created_at: new Date().toISOString(), so_id: '10000000-0000-4000-8000-000000000004',
      product_id: '10000000-0000-4000-8000-000000000005', quantity: 2,
      unit_price_usd: 40, unit_price_syp: 500000, line_total_usd: 80, line_total_syp: 1000000,
      is_settled: false, settled_at: null, product_name_snapshot: 'Audit vase',
      product_sku_snapshot: 'AUDIT-1', unit_cost_usd_snapshot: 20, unit_cost_syp_snapshot: 250000,
      supplier_id_snapshot: '10000000-0000-4000-8000-000000000003',
      supplier_name_snapshot: 'Audit supplier', is_consignment_snapshot: true, snapshot_source: 'sale_transaction',
    }]),
  }));
  await login(page);
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/settings');
  await page.locator('#er-rate').fill('0');
  await page.getByRole('button', { name: 'Save exchange rate' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  const validation = await inspect(page);
  await page.goto('/consignment');
  const supplier = page.getByRole('button', { name: /Audit supplier/ });
  await expect(supplier).toBeVisible({ timeout: 60_000 });
  const expandedBefore = await supplier.getAttribute('aria-expanded');
  await supplier.click();
  await expect(page.getByText('Audit vase').filter({ visible: true }).first()).toBeVisible();
  const expandedAfter = await supplier.getAttribute('aria-expanded');
  const disclosure = await inspect(page);
  await mkdir(auditDirectory, { recursive: true });
  await writeFile(`${auditDirectory}/settings-and-consignment.json`,
    JSON.stringify({ validation, expandedBefore, expandedAfter, disclosure }, null, 2));
});

test('expanded UI interaction audit', async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem('i18nextLng', 'en');
    localStorage.setItem('theme', 'dark');
  });
  await mockAuditBusiness(page, 'admin');
  await login(page);
  await expect(page).toHaveURL(/\/$/);
  const results: unknown[] = [];
  const cases: { route: string; steps: string[]; special?: 'sale' | 'cart' | 'help' }[] = [
    { route: '/inventory', steps: ['inventory.addProduct'] },
    { route: '/inventory', steps: ['categoryManager.manageCategories'] },
    { route: '/inventory', steps: ['inventory.adjustStock'] },
    { route: '/inventory', steps: ['common.edit'] },
    { route: '/inventory', steps: ['inventory.archiveProduct'] },
    { route: '/purchases', steps: ['purchases.addInvoice'] },
    { route: '/purchases', steps: ['purchases.shortages', 'shortages.addNeed'] },
    { route: '/purchases', steps: ['purchases.returns', 'returns.addReturn'] },
    { route: '/purchases/suppliers', steps: ['suppliers.addSupplier'] },
    { route: '/purchases/suppliers', steps: ['common.edit'] },
    { route: '/admin/users', steps: ['users.addUser'] },
    { route: '/admin/users', steps: ['common.edit'] },
    { route: '/reports', steps: ['reports.customRange'] },
    { route: '/sales', steps: [], special: 'sale' },
    { route: '/pos', steps: [], special: 'cart' },
    { route: '/inventory', steps: [], special: 'help' },
  ];
  const directory = auditDirectory;
  await mkdir(directory, { recursive: true });
  for (const [index, item] of cases.entries()) {
    await page.goto(item.route);
    try {
      if (item.special === 'sale') {
        await page.getByRole('button', { name: /Completed/ }).first().click({ timeout: 10000 });
        await page.getByRole('button', { name: label('sales.return'), exact: true }).first().click({ timeout: 10000 });
      } else if (item.special === 'cart') {
        await page.getByRole('button', { name: /Test lamp/ }).click({ timeout: 10000 });
        await page.getByRole('button', { name: 'Cart (1)', exact: true }).click({ timeout: 10000 });
      } else if (item.special === 'help') {
        await page.locator('#inv-search').fill('lamp');
        await page.locator('#inv-search').press('Shift+Slash');
      } else {
        for (const key of item.steps) {
          await page.getByRole('button', { name: label(key) }).first().click({ timeout: 10000 });
        }
      }
      await page.waitForTimeout(500);
      const before = await interactionState(page);
      const details = await inspect(page);
      if ([0, 2, 5, 14].includes(index)) {
        await page.screenshot({ path: `${directory}/interaction-${index}.png` });
      }
      await page.keyboard.press('Tab');
      const afterTab = await interactionState(page);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      results.push({ ...item, before, details, afterTab, afterEscape: await interactionState(page) });
    } catch (error) {
      results.push({ ...item, skipped: String(error).slice(0, 400) });
    }
    await writeFile(`${directory}/interactions.json`, JSON.stringify(results, null, 2));
  }
  expect(results.filter(result => 'skipped' in (result as object))).toEqual([]);
});

test('expanded UI mobile clipping audit', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    localStorage.setItem('i18nextLng', 'ar');
    localStorage.setItem('theme', 'light');
  });
  await mockAuditBusiness(page, 'admin');
  await login(page);
  await expect(page).toHaveURL(/\/$/);
  const results: unknown[] = [];
  for (const width of [320, 390]) for (const route of ['/purchases', '/reports', '/inventory', '/pos']) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(route);
    await expect(page.locator('main h1, main h2').first()).toBeVisible({ timeout: 60_000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 });
    const clipped = await page.evaluate(() => Array.from(document.querySelectorAll('main button, main select, main input'))
      .flatMap(el => {
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height) return [];
        const clips: string[] = [];
        if (rect.left < -1 || rect.right > innerWidth + 1) clips.push('viewport');
        for (let parent = el.parentElement; parent; parent = parent.parentElement) {
          const style = getComputedStyle(parent);
          if (!['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowX)) continue;
          const bounds = parent.getBoundingClientRect();
          if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1) clips.push(style.overflowX);
        }
        return clips.length ? [{ text: (el.textContent || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 80),
          left: Math.round(rect.left), right: Math.round(rect.right), clips }] : [];
      }));
    results.push({ route, width, clipped });
    expect(clipped, `${route} at ${width}px`).toEqual([]);
  }
  await mkdir(auditDirectory, { recursive: true });
  await writeFile(`${auditDirectory}/mobile-clipping.json`, JSON.stringify(results, null, 2));
});

for (const language of ['en', 'ar']) for (const theme of ['dark', 'light']) for (const width of [1440, 390]) {
  test(`expanded UI audit ${language} ${theme} ${width}`, async ({ page }) => {
    test.setTimeout(600_000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.addInitScript(({ language, theme }) => {
      localStorage.setItem('i18nextLng', language);
      localStorage.setItem('theme', theme);
    }, { language, theme });
    await mockAuditBusiness(page, 'admin');
    const results: unknown[] = [];
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 60_000 });
    results.push({ route: '/login', state: 'initial', ...await inspect(page) });
    await login(page);
    await expect(page).toHaveURL(/\/$/);
    for (const route of routes) {
      await page.goto(route);
      await expect(page.locator('main h1, main h2').first()).toBeVisible({ timeout: 60_000 });
      const settled = await page.waitForLoadState('networkidle', { timeout: 15000 }).then(() => true, () => false);
      results.push({ route, state: 'initial', settled, ...await inspect(page) });
      if (process.env.UI_AUDIT_IMAGES && ((language === 'en' && theme === 'dark' && width === 1440)
        || (language === 'ar' && theme === 'light' && width === 390))) {
        const directory = auditDirectory;
        await mkdir(directory, { recursive: true });
        await page.screenshot({ path: `${directory}/${language}-${theme}-${width}-${route.replaceAll('/', '_') || 'home'}.png` });
      }
    }
    const directory = auditDirectory;
    await mkdir(directory, { recursive: true });
    await writeFile(`${directory}/${language}-${theme}-${width}.json`, JSON.stringify({ results, errors }, null, 2));
    expect(errors).toEqual([]);
  });
}
