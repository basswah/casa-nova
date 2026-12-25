import { test, expect } from './fixtures';
import { login } from './helpers/mockApp';
import { mockBusiness, PRODUCT_ID } from './helpers/mockBusiness';
import ar from '../src/i18n/locales/ar.json' with { type: 'json' };

const routes = [
  { path: '/', title: 'Dashboard', roles: ['admin','manager'] },
  { path: '/inventory', title: 'Inventory', roles: ['admin','manager'] },
  { path: '/pos', title: 'Point of Sale', roles: ['admin','manager','cashier'] },
  { path: '/purchases/suppliers', title: 'Suppliers', roles: ['admin','manager'] },
  { path: '/purchases', title: 'Manage supplier invoices and incoming stock', roles: ['admin','manager'] },
  { path: '/reports', title: 'Reports', roles: ['admin','manager'] },
  { path: '/sales', title: 'Sales History', roles: ['admin','manager','cashier'] },
  { path: '/consignment', title: 'Consignment Sales', roles: ['admin','manager'] },
  { path: '/returns', title: 'Returns History', roles: ['admin','manager','cashier'] },
  { path: '/admin/users', title: 'User Management', roles: ['admin'] },
  { path: '/settings', title: 'Settings', roles: ['admin','manager'] },
  { path: '/profile', title: 'Profile', roles: ['admin','manager','cashier'] },
];

for (const role of ['admin','manager','cashier'] as const) {
  test(`${role}: every page either loads or redirects according to permissions`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await mockBusiness(page,role);
    await login(page);
    await expect(page).toHaveURL(role === 'cashier' ? /\/pos$/ : /\/$/);
    for (const route of routes) {
      await test.step(route.path, async () => {
        await page.goto(route.path);
        if (route.roles.includes(role)) {
          await expect(page.getByRole('heading',{name:route.title,exact:true})).toBeVisible({timeout:15000});
        } else {
          await expect(page).toHaveURL(role === 'cashier' ? /\/pos$/ : /\/$/);
        }
      });
    }
    expect(errors).toEqual([]);
  });
}

test('cashier completes a discounted sale and the cart clears only on success', async ({ page }) => {
  const {tables,requests} = await mockBusiness(page,'cashier');
  let fail=true;
  await page.route('**/rest/v1/rpc/complete_sale_v3',route=>fail
    ? route.fulfill({contentType:'application/json',body:JSON.stringify({success:false,error:'Checkout denied'})})
    : route.fallback());
  await login(page);
  await expect(page.getByRole('heading',{name:'Point of Sale',exact:true})).toBeVisible();
  await page.getByRole('button',{name:/Test lamp/}).click();
  await page.getByRole('button',{name:'Cart (1)',exact:true}).click();
  await page.getByLabel('Discount',{exact:true}).fill('10');
  await page.getByRole('button',{name:'Complete Sale',exact:true}).click();
  await expect(page.getByText('Sale was rejected. Review the cart and try again.',{exact:true})).toBeVisible();
  await expect(page.getByLabel('Discount',{exact:true})).toHaveValue('10');
  expect(tables.products.find(row=>row.id===PRODUCT_ID)?.quantity).toBe(3);
  fail=false;
  await page.getByRole('button',{name:'Complete Sale',exact:true}).click();
  await expect(page.getByText('Sale completed successfully!',{exact:true})).toBeVisible();
  expect(tables.products.find(row=>row.id===PRODUCT_ID)?.quantity).toBe(2);
  const checkout=requests.find(request=>request.table==='complete_sale_v3');
  expect(checkout?.body).toMatchObject({p_payment_method:'cash',
    p_discount:10,p_items:[{product_id:PRODUCT_ID,quantity:1,unit_price_usd:25,unit_price_syp:312500}]});
  await expect(page.getByRole('button',{name:'Complete Sale',exact:true})).toHaveCount(0);
});

test('offline checkout stays pending and retries the same operation after reconnecting', async ({ page }) => {
  await mockBusiness(page,'cashier');
  let attempts = 0;
  const operationIds: string[] = [];
  await page.route('**/rest/v1/rpc/complete_sale_v3',route=>{
    attempts += 1;
    operationIds.push(String((route.request().postDataJSON() as {p_operation_id:string}).p_operation_id));
    return attempts === 1 ? route.abort('failed') : route.fulfill({
      contentType:'application/json',body:JSON.stringify({success:true,order_id:'30000000-0000-4000-8000-000000000003'}),
    });
  });
  await login(page);
  await expect(page.getByRole('heading',{name:'Point of Sale',exact:true})).toBeVisible();
  await page.getByRole('button',{name:/Test lamp/}).click();
  await page.getByRole('button',{name:'Cart (1)',exact:true}).click();
  await page.context().setOffline(true);
  await expect(page.getByRole('status')).toHaveText('Network unavailable — the sale cannot be confirmed now');
  await page.getByRole('button',{name:'Complete Sale',exact:true}).click();
  await expect(page.getByText('Sale result is not confirmed yet. Retry with the same operation.',{exact:true})).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByRole('status')).toHaveText('Network available — the server must confirm the sale');
  await page.getByRole('button',{name:'Check or retry sale',exact:true}).click();
  await expect(page.getByText('Sale completed successfully!',{exact:true})).toBeVisible();
  expect(operationIds).toHaveLength(2);
  expect(operationIds[1]).toBe(operationIds[0]);
});

test('a committed sale with a lost response is recovered after reload without a second sale', async ({ page }) => {
  await mockBusiness(page, 'cashier');
  let recovered = false;
  const ids: string[] = [];
  await page.route('**/rest/v1/rpc/complete_sale_v3', route => {
    ids.push(String((route.request().postDataJSON() as { p_operation_id: string }).p_operation_id));
    return route.abort('failed');
  });
  await page.route('**/rest/v1/rpc/get_operation_status', route => {
    const body = route.request().postDataJSON() as { p_operation_id: string; p_operation_type?: string };
    const found = recovered && body.p_operation_id === ids[0] && body.p_operation_type === 'sale';
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(found
      ? { found: true, result: { success: true, order_id: '30000000-0000-4000-8000-000000000003' } }
      : { found: false }) });
  });
  await login(page);
  await page.getByRole('button', { name: /Test lamp/ }).click();
  await page.getByRole('button', { name: 'Cart (1)', exact: true }).click();
  await page.getByRole('button', { name: 'Complete Sale', exact: true }).click();
  await expect(page.getByText('Sale result is not confirmed yet. Retry with the same operation.', { exact: true })).toBeVisible();
  recovered = true;
  await page.reload();
  await expect(page.getByText('Operation confirmed.', { exact: true })).toBeVisible();
  expect(ids).toHaveLength(1);
  await expect.poll(() => page.evaluate(() => new Promise<number>((resolve, reject) => {
    const request = indexedDB.open('casa-nova-pending');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const count = request.result.transaction('operations').objectStore('operations').count();
      count.onsuccess = () => { resolve(count.result); request.result.close(); };
      count.onerror = () => reject(count.error);
    };
  }))).toBe(0);
});

test('switching accounts keeps another cashier’s pending sale private', async ({ page }) => {
  test.setTimeout(90_000);
  const first = '00000000-0000-4000-8000-000000000001';
  const second = '00000000-0000-4000-8000-000000000002';
  let account = first;
  await mockBusiness(page, 'cashier', { getUserId: () => account });
  const checked: string[] = [];
  let operationId = '';
  await page.route('**/rest/v1/rpc/complete_sale_v3', route => {
    operationId = String((route.request().postDataJSON() as { p_operation_id: string }).p_operation_id);
    return route.abort('failed');
  });
  await page.route('**/rest/v1/rpc/get_operation_status', route => {
    checked.push(String((route.request().postDataJSON() as { p_operation_id: string }).p_operation_id));
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ found: false }) });
  });
  await login(page);
  await page.getByRole('button', { name: /Test lamp/ }).click();
  await page.getByRole('button', { name: 'Cart (1)', exact: true }).click();
  await page.getByRole('button', { name: 'Complete Sale', exact: true }).click();
  await expect(page.getByText('Sale result is not confirmed yet. Retry with the same operation.', { exact: true })).toBeVisible();
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await expect(page.getByLabel(/email/i)).toBeVisible({ timeout: 20_000 });
  account = second;
  checked.length = 0;
  await login(page);
  await expect(page.getByRole('heading', { name: 'Point of Sale', exact: true })).toBeVisible();
  await expect(page.getByText('Unconfirmed operation · Sale')).toHaveCount(0);
  expect(checked).not.toContain(operationId);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await expect(page.getByLabel(/email/i)).toBeVisible({ timeout: 20_000 });
  account = first;
  await login(page);
  await expect(page.getByText('Unconfirmed operation · Sale')).toBeVisible();
  await expect.poll(() => checked.includes(operationId)).toBe(true);
});

test('a failed product save preserves the entered values for retry', async ({ page }) => {
  const {tables} = await mockBusiness(page);
  let fail=true;
  await page.route('**/rest/v1/products?**',route=>fail && route.request().method()==='POST'
    ? route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({message:'Simulated save failure'})})
    : route.fallback());
  await login(page);
  await page.goto('/inventory');
  await page.getByRole('button',{name:'+ Add Product',exact:true}).click();
  await page.locator('#pf-name').fill('Unsaved product');
  await page.locator('#pf-price-usd').fill('8');
  await page.locator('#pf-cost-usd').fill('4');
  await page.locator('#pf-qty').fill('2');
  await page.getByRole('button',{name:'Add Product',exact:true}).click();
  await expect(page.getByText('Could not save. Check your access or connection and try again.',{exact:true})).toBeVisible();
  await expect(page.locator('#pf-name')).toHaveValue('Unsaved product');
  await expect(page.locator('#pf-price-usd')).toHaveValue('8');
  fail=false;
  await page.getByRole('button',{name:'Add Product',exact:true}).click();
  await expect(page.locator('#pf-name')).toHaveCount(0);
  expect(tables.products.some(row=>row.name==='Unsaved product')).toBe(true);
});

test('a failed product archive stays open and can be retried', async ({ page }) => {
  const {tables} = await mockBusiness(page);
  let fail=true;
  await page.route('**/rest/v1/products?**',route=>fail && route.request().method()==='PATCH'
    ? route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({message:'Simulated archive failure'})})
    : route.fallback());
  await login(page);
  await page.goto('/inventory');
  await page.getByRole('button',{name:'Archive product: Test lamp',exact:true}).click();
  await page.getByRole('button',{name:'Archive product',exact:true}).click();
  await expect(page.getByRole('alert')).toHaveText('Could not save. Check your access or connection and try again.');
  await expect(page.getByRole('heading',{name:'Archive product',exact:true})).toBeVisible();
  expect(tables.products.some(row=>row.id===PRODUCT_ID)).toBe(true);
  fail=false;
  await page.getByRole('button',{name:'Archive product',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Archive product',exact:true})).toHaveCount(0);
  await expect(page.getByText('Test lamp',{exact:true})).toHaveCount(0);
});

test('inventory can create and edit a product without losing converted prices', async ({ page }) => {
  const {tables} = await mockBusiness(page);
  await login(page);
  await page.goto('/inventory');
  await page.getByRole('button',{name:'+ Add Product',exact:true}).click();
  await page.locator('#pf-name').fill('New test lamp');
  await page.locator('#pf-price-usd').fill('12.50');
  await page.locator('#pf-cost-usd').fill('7');
  await page.locator('#pf-qty').fill('4');
  await page.getByRole('button',{name:'Add Product',exact:true}).click();
  await expect(page.getByText('New test lamp',{exact:true})).toBeVisible();
  expect(tables.products.find(row=>row.name==='New test lamp')).toMatchObject({
    price_usd:12.5,price_syp:156250,cost_usd:7,cost_syp:87500,quantity:4,
  });
  const sku=tables.products.find(row=>row.name==='New test lamp')?.sku;
  await page.getByRole('button',{name:'Edit',exact:true}).last().click();
  await expect(page.locator('#pf-price-usd')).toHaveValue('12.5');
  await page.locator('#pf-name').fill('Edited test lamp');
  await page.locator('#pf-price-usd').fill('20');
  await page.getByRole('button',{name:'Update Product',exact:true}).click();
  await expect(page.getByText('Edited test lamp',{exact:true})).toBeVisible();
  expect(tables.products.find(row=>row.name==='Edited test lamp')).toMatchObject({
    sku,price_usd:20,price_syp:250000,cost_usd:7,cost_syp:87500,quantity:4,
  });
});

test('settings validate an exchange rate and save store information', async ({ page }) => {
  const {tables,requests} = await mockBusiness(page);
  await login(page);
  await page.goto('/settings');
  const rate=page.locator('#er-rate');
  await expect(rate).toHaveValue('12500');
  await rate.fill('0');
  await page.getByRole('button',{name:'Save exchange rate',exact:true}).click();
  expect(requests.some(request=>request.table==='save_settings_v2')).toBe(false);
  await rate.fill('13000');
  await page.getByRole('button',{name:'Save exchange rate',exact:true}).click();
  await page.getByRole('dialog',{name:'Review exchange rate'}).getByRole('button',{name:'Confirm'}).click();
  await expect.poll(()=>tables.settings.find(row=>row.key==='exchange_rate')?.value).toBe('13000');
  await page.locator('#si-name').fill('Updated store');
  await page.locator('#si-address').fill('Updated address');
  await page.getByRole('button',{name:'Save store information',exact:true}).click();
  await expect.poll(()=>tables.settings.find(row=>row.key==='store_name')?.value).toBe('Updated store');
  await expect.poll(()=>tables.settings.find(row=>row.key==='store_address')?.value).toBe('Updated address');
});

test('a newly created supplier is available when preparing a purchase invoice', async ({ page }) => {
  const {tables} = await mockBusiness(page);
  await login(page);
  await page.goto('/purchases/suppliers');
  await page.getByRole('button',{name:'+ Add Supplier',exact:true}).click();
  await page.locator('#sf-name').fill('New supplier');
  await page.locator('#sf-contact').fill('555123');
  await page.getByRole('button',{name:'Add Supplier',exact:true}).click();
  await expect(page.locator('#sf-name')).toHaveCount(0);
  expect(tables.suppliers.find(row=>row.name==='New supplier')).toMatchObject({contact_info:'555123'});
  await page.goto('/purchases');
  await page.getByRole('button',{name:'+ New Invoice',exact:true}).first().click();
  await expect(page.locator('#po-supplier option',{hasText:'New supplier'})).toHaveCount(1);
});

test('purchase totals and store day match the invoice request near Damascus midnight', async ({ page }) => {
  const { tables } = await mockBusiness(page);
  tables.settings.find(row => row.key === 'exchange_rate')!.value = '1.4';
  await page.clock.setFixedTime(new Date('2026-12-20T22:30:00Z'));
  await page.route('**/rest/v1/rpc/create_purchase_invoice_v2', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ success: true, order_id: '30000000-0000-4000-8000-000000000003' }),
  }));
  await login(page);
  await page.goto('/purchases');
  await page.getByRole('button', { name: '+ New Invoice', exact: true }).first().click();
  await page.locator('#po-supplier').selectOption({ label: 'Test supplier' });
  await page.locator('#po-prod-0').selectOption(PRODUCT_ID);
  await page.locator('#po-qty-0').fill('3');
  await page.locator('#po-usd-0').fill('1');
  await expect(page.getByText('4.20', { exact: true })).toHaveCount(2);
  const request = page.waitForRequest('**/rest/v1/rpc/create_purchase_invoice_v2');
  await page.getByRole('button', { name: 'Create Invoice', exact: true }).click();
  expect((await request).postDataJSON()).toMatchObject({
    p_order: { order_date: '2026-12-21' },
    p_items: [{ quantity: 3, unit_price_usd: 1, unit_price_syp: 1.4 }],
  });
});

test('cashier can use the Arabic cart on a mobile screen', async ({ page }) => {
  await page.setViewportSize({width:375,height:812});
  const {tables} = await mockBusiness(page,'cashier');
  await login(page);
  await expect(page.getByRole('heading',{name:'Point of Sale',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'التبديل إلى العربية',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await page.getByRole('button',{name:/Test lamp/}).click();
  await page.getByRole('button',{name:'السلة (1)',exact:true}).click();
  await expect(page.locator('#cart-discount')).toHaveValue('0');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole('button',{name:ar.pos.checkout,exact:true}).click();
  await expect(page.getByText(ar.pos.saleComplete,{exact:true})).toBeVisible();
  expect(tables.products.find(row=>row.id===PRODUCT_ID)?.quantity).toBe(2);
});
