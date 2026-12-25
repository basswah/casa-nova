import { mkdir, writeFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
import { login } from './helpers/mockApp';
import { mockBusiness, PRODUCT_ID } from './helpers/mockBusiness';

test.skip(!process.env.UI_AUDIT, 'Run with UI_AUDIT=1');

const directory = process.env.UI_AUDIT_OUTPUT ?? 'docs/ui-expanded-2026-12-21';
const save = async (name: string, value: unknown) => {
  await mkdir(directory, { recursive: true });
  await writeFile(`${directory}/${name}.json`, JSON.stringify(value, null, 2));
};

const seed = async (page: Page) => {
  const { tables, requests } = await mockBusiness(page);
  const now = new Date().toISOString();
  const orderId = '20000000-0000-4000-8000-000000000001';
  const supplier = tables.suppliers[0];
  tables.purchase_orders.push({ id: orderId, supplier_id: supplier.id, supplier,
    order_date: now.slice(0, 10), total_usd: 20, total_syp: 250000, status: 'pending', created_at: now });
  tables.purchase_order_items.push({ id: 'audit-line', po_id: orderId, product_id: PRODUCT_ID,
    quantity: 2, unit_price_usd: 10, unit_price_syp: 125000,
    line_total_usd: 20, line_total_syp: 250000, created_at: now });
  tables.purchase_needs.push({ id: 'audit-need', name: 'Audit need', quantity: 2,
    notes: 'Long note '.repeat(14), status: 'pending', created_by: null, created_at: now });
  tables.purchase_returns.push({ id: 'audit-return', product_id: PRODUCT_ID, po_id: orderId,
    quantity: 1, unit_price_usd: 10, unit_price_syp: 125000, reason: 'Audit reason',
    created_by: null, created_at: now });
  return { orderId, requests };
};

const controlStyles = async (page: Page, selector: string) => page.locator(selector).evaluateAll(elements =>
  elements.map(el => {
    let opacity = 1;
    for (let node: Element | null = el; node; node = node.parentElement) {
      opacity *= Number(getComputedStyle(node).opacity);
    }
    return { text: el.textContent?.trim(), label: el.getAttribute('aria-label'),
      title: el.getAttribute('title'), opacity };
  }));

test('expanded states purchase details and mobile row actions', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => { localStorage.setItem('i18nextLng', 'ar'); });
  const { orderId } = await seed(page);
  await login(page);
  await page.evaluate(() => localStorage.setItem('i18nextLng', 'ar'));
  await page.goto(`/purchases/${orderId}`);
  await expect(page.locator('main h1').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  const direct = { path: new URL(page.url()).pathname,
    detailDialogs: await page.getByRole('heading', { name: 'تفاصيل الفاتورة' }).count(),
    headings: await page.locator('main h1, main h2').allTextContents() };
  await expect(page.getByRole('heading', { name: 'تفاصيل الفاتورة' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'عرض', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'تفاصيل الفاتورة' })).toBeVisible();
  const detail = await page.locator('body').innerText();
  await page.locator('button').filter({ has: page.locator('svg') }).count();
  await page.goto('/purchases');
  await page.getByRole('button', { name: /الاحتياجات|النواقص/ }).first().click();
  await expect(page.getByText('Audit need', { exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');
  const needs = await controlStyles(page, '.group button');
  await page.getByRole('button', { name: /المرتجعات/ }).first().click();
  await expect(page.getByText('Test lamp', { exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');
  const returns = await controlStyles(page, '.group button');
  await save('purchase-detail-mobile-states', { direct, detailContainsProduct: detail.includes('Test lamp'), needs, returns });
});

test('expanded states return selection and navigation', async ({ page }) => {
  test.setTimeout(180_000);
  await seed(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.goto('/sales');
  await page.getByRole('button', { name: /Completed/ }).first().click();
  const row = page.locator('tbody tr').first();
  await expect(row).toBeVisible();
  const selection = row.getByRole('button').first();
  const selectionLabel = await selection.getAttribute('aria-label');
  const selectedBefore = await selection.getAttribute('aria-pressed');
  await selection.click();
  const selectedAfter = await selection.getAttribute('aria-pressed');
  await page.getByRole('button', { name: /Return Selected/ }).click();
  await expect(page.getByRole('heading', { name: /Return Product/ })).toBeVisible();
  const returnForm = await page.locator('body').innerText();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const afterEscape = await page.getByRole('heading', { name: /Return Product/ }).count();
  await page.goto('/profile');
  await page.getByRole('button', { name: /Open navigation menu/ }).click();
  const navBefore = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 300));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const navAfter = await page.evaluate(() => ({
    active: document.activeElement?.outerHTML.slice(0, 300),
    drawerVisible: Array.from(document.querySelectorAll('button')).some(el =>
      el.getAttribute('aria-label') === 'Close navigation menu' && getComputedStyle(el).visibility !== 'hidden'),
  }));
  await save('return-and-navigation-states', { selectionLabel, selectedBefore, selectedAfter,
    returnForm: returnForm.slice(-2500), afterEscape, navBefore, navAfter });
});

test('expanded states invoice row removal and rejected save', async ({ page }) => {
  test.setTimeout(180_000);
  const { tables } = await mockBusiness(page);
  await page.route('**/rest/v1/rpc/create_purchase_invoice_v2', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ success: false, error: 'Simulated invoice rejection' }),
  }));
  await login(page);
  await page.goto('/purchases');
  await page.getByRole('button', { name: /New Invoice/ }).first().click();
  await page.locator('#po-supplier').selectOption(String(tables.suppliers[0].id));
  await page.locator('#po-prod-0').selectOption(PRODUCT_ID);
  await page.locator('#po-qty-0').fill('3');
  await page.locator('#po-usd-0').fill('0.01');
  await page.getByRole('button', { name: /Add Item/ }).click();
  await page.locator('#po-prod-1').selectOption(String(tables.products[1].id));
  await page.locator('#po-qty-1').fill('2');
  await page.getByRole('button', { name: 'Remove', exact: true }).nth(1).click();
  const afterRemoval = await page.locator('select[id^="po-prod-"]').evaluateAll(
    elements => elements.map(el => (el as HTMLSelectElement).value));
  // Restore a complete line for the separate rejection check.
  await page.locator('#po-prod-0').selectOption(PRODUCT_ID);
  await page.locator('#po-qty-0').fill('3');
  await page.locator('#po-usd-0').fill('0.01');
  await page.getByRole('button', { name: /Create Invoice/ }).click();
  await expect(page.getByText('Simulated invoice rejection').first()).toBeVisible();
  const afterFailure = {
    supplier: await page.locator('#po-supplier').inputValue(),
    product: await page.locator('#po-prod-0').inputValue(),
    quantity: await page.locator('#po-qty-0').inputValue(),
    price: await page.locator('#po-usd-0').inputValue(),
  };
  await save('invoice-removal-and-failure', { expectedRemaining: [PRODUCT_ID], afterRemoval, afterFailure });
});

test('expanded states returns read failure versus empty', async ({ page }) => {
  test.setTimeout(180_000);
  await mockBusiness(page);
  await page.route('**/rest/v1/returns?*', route => route.fulfill({
    status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'Simulated returns failure' }),
  }));
  await login(page);
  await page.goto('/returns');
  await expect(page.getByRole('heading', { name: 'Returns History' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('alert').getByRole('button', { name: 'Retry' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('No returns recorded yet')).toHaveCount(0);
  await save('returns-error-state', { emptyMessage: await page.getByText('No returns recorded yet').count(),
    errorMessage: await page.getByRole('alert').count() });
});

test('expanded states report month availability', async ({ page }) => {
  test.setTimeout(180_000);
  const { requests } = await mockBusiness(page);
  const year = new Date().getFullYear();
  await page.route('**/rest/v1/rpc/get_available_report_months', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify([{ year, month: 1 }, { year, month: 12 }]),
  }));
  await login(page);
  await page.goto('/reports');
  await page.getByRole('button', { name: /Custom/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'By Month', exact: true }).click();
  await expect(page.getByRole('button', { name: 'January', exact: true })).toBeVisible();
  const months = [];
  for (const month of ['January', 'February', 'December']) {
    months.push({ month, disabled: await page.getByRole('button', { name: month, exact: true }).isDisabled() });
  }
  await expect(page.getByRole('button', { name: 'February', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'January', exact: true }).click();
  await page.getByRole('button', { name: /View.*January/ }).click();
  await expect.poll(() => requests.filter(r => r.table === 'get_sales_report')
    .some(r => JSON.stringify(r.body).includes(`${year}-01-01`))).toBe(true);
  await save('report-month-availability', { available: [1, 12], months,
    reportRequests: requests.filter(r => r.table === 'get_sales_report') });
});

test('expanded states purchase return rejection preserves inputs', async ({ page }) => {
  test.setTimeout(180_000);
  const { tables } = await mockBusiness(page);
  const invoiceId = '20000000-0000-4000-8000-000000000001';
  const lineId = '20000000-0000-4000-8000-000000000002';
  tables.purchase_orders.push({ id: invoiceId, status: 'received', order_date: '2026-12-01',
    supplier_id: tables.suppliers[0].id, total_usd: 30, total_syp: 375000, created_at: new Date().toISOString() });
  tables.purchase_order_items.push({ id: lineId, po_id: invoiceId, product_id: PRODUCT_ID, quantity: 3,
    unit_price_usd: 10, unit_price_syp: 125000, line_total_usd: 30, line_total_syp: 375000, created_at: new Date().toISOString() });
  await page.route('**/rest/v1/rpc/create_linked_purchase_return', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ success: false, error: 'Simulated return rejection' }),
  }));
  await login(page);
  await page.goto('/purchases');
  await page.getByRole('button', { name: 'Returns', exact: true }).click();
  await page.getByRole('button', { name: /Record Purchase Return/ }).first().click();
  const form = page.locator('form').filter({ has: page.locator('textarea') });
  await form.locator('select').nth(0).selectOption(invoiceId);
  await form.locator('select').nth(1).selectOption(lineId);
  await form.locator('input[type="number"]').first().fill('2');
  await form.locator('textarea').fill('Damaged packaging');
  await form.getByRole('button', { name: 'Submit Return' }).click();
  await expect(page.getByText('Simulated return rejection').first()).toBeVisible();
  const state = { line: await form.locator('select').nth(1).inputValue(),
    quantity: await form.locator('input[type="number"]').first().inputValue(),
    reason: await form.locator('textarea').inputValue() };
  await save('purchase-return-rejection', state);
});

test('expanded states invoice cancellation and reopening', async ({ page }) => {
  test.setTimeout(180_000);
  const { tables } = await mockBusiness(page);
  await page.route('**/rest/v1/rpc/create_purchase_invoice_v2', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ success: true, order_id: '20000000-0000-4000-8000-000000000002' }),
  }));
  await login(page);
  await page.goto('/purchases');
  const open = page.getByRole('button', { name: /New Invoice/ }).first();
  await open.click();
  await page.locator('#po-supplier').selectOption(String(tables.suppliers[0].id));
  await page.locator('#po-prod-0').selectOption(PRODUCT_ID);
  await page.locator('#po-qty-0').fill('2');
  await page.getByRole('heading', { name: /New Invoice/ }).locator('..').getByRole('button').first().click();
  await expect(page.locator('#po-supplier')).toHaveCount(0);
  await open.click();
  await expect(page.locator('#po-supplier')).toBeVisible();
  const cancelled = { supplier: await page.locator('#po-supplier').inputValue(),
    product: await page.locator('#po-prod-0').inputValue(), quantity: await page.locator('#po-qty-0').inputValue() };
  await page.locator('#po-usd-0').fill('10');
  await page.getByRole('button', { name: 'Create Invoice' }).click();
  await expect(page.locator('#po-supplier')).toHaveCount(0);
  await open.click();
  await expect(page.locator('#po-supplier')).toBeVisible();
  const submitted = { supplier: await page.locator('#po-supplier').inputValue(),
    product: await page.locator('#po-prod-0').inputValue(), quantity: await page.locator('#po-qty-0').inputValue() };
  await save('invoice-reopen', { cancelled, submitted });
});

for (const language of ['ar', 'en'] as const) {
  test(`expanded states long names on narrow ${language}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 320, height: 700 });
    const { tables } = await mockBusiness(page);
    const longName = language === 'ar' ? 'مصباح منزلي طويل الاسم متعدد الكلمات ' : 'Long product name with several words ';
    tables.products[0].name = longName.repeat(4).trim();
    tables.suppliers[0].name = longName.repeat(3).trim();
    await login(page);
    await page.evaluate(lang => localStorage.setItem('i18nextLng', lang), language);
    const results = [];
    for (const route of ['/pos', '/inventory', '/purchases/suppliers']) {
      await page.goto(route);
      await expect(page.locator('main h1, main h2').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      results.push({ route, ...await page.evaluate(() => ({
        viewport: innerWidth, documentWidth: document.documentElement.scrollWidth,
        truncated: Array.from(document.querySelectorAll('main .truncate, main .line-clamp-2'))
          .filter(el => el.scrollWidth > el.clientWidth + 1)
          .map(el => el.textContent?.trim().slice(0, 100)),
        overflowNodes: Array.from(document.querySelectorAll('main *')).flatMap(el => {
          const rect = el.getBoundingClientRect();
          return rect.width && (rect.right > innerWidth + 2 || rect.left < -2)
            ? [{ tag: el.tagName, className: el.getAttribute('class')?.slice(0, 100),
              text: el.textContent?.trim().slice(0, 50), left: Math.round(rect.left), right: Math.round(rect.right) }]
            : [];
        }).slice(0, 12),
      })) });
    }
    await save(`long-names-${language}`, results);
  });
}
