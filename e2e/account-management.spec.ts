import { test, expect } from './fixtures';
import { login, mockApp } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';
import ar from '../src/i18n/locales/ar.json' with { type: 'json' };

test('admin reviews an incomplete account after checking it manually', async ({ page }) => {
  await mockBusiness(page, 'admin');
  let resolved = false;
  const review = {
    id: '30000000-0000-4000-8000-000000000003',
    actor_id: '10000000-0000-4000-8000-000000000001',
    target_id: '20000000-0000-4000-8000-000000000002',
    auth_fields: ['email'], profile_fields: ['role'], failed_stage: 'create_profile_cleanup',
    failure_code: 'cleanup_failed', created_at: new Date().toISOString(),
  };
  await page.route('**/functions/v1/manage-users/reconciliations', route =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(resolved ? [] : [review]) }));
  await page.route('**/functions/v1/manage-users/resolve-reconciliation', route => {
    expect(route.request().postDataJSON()).toEqual({ id: review.id });
    resolved = true;
    return route.fulfill({ contentType: 'application/json', body: '{"resolved":true}' });
  });
  await login(page);
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/admin/users');
  await expect(page.getByText(review.target_id)).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Mark reviewed' }).click();
  await expect(page.getByText('No outstanding account reviews.')).toBeVisible();
});

for(const role of ['admin','manager','cashier'] as const){
  test(`${role}: Arabic profile shows the correct account role`,async({page})=>{
    await mockApp(page,role);
    await login(page);
    await expect(page).toHaveURL(role==='cashier'?/\/pos$/:/\/$/);
    await page.goto('/profile');
    await page.getByRole('button',{name:'التبديل إلى العربية',exact:true}).click();
    await expect(page.getByText(ar.users.roles[role],{exact:true}).first()).toBeVisible();
    if(role!=='admin'){
      await expect(page.getByRole('link',{name:ar.nav.users,exact:true})).toHaveCount(0);
      let accountRequests=0;
      page.on('request',request=>{if(request.url().includes('/functions/v1/manage-users/'))accountRequests++;});
      await page.goto('/admin/users');
      await expect(page).toHaveURL(role==='cashier'?/\/pos$/:/\/$/);
      expect(accountRequests).toBe(0);
    }
  });
}

test('General Manager can reset another password and change its role; blank password preserves it',async({page})=>{
  await mockApp(page,'admin');
  const id='20000000-0000-4000-8000-000000000002';
  const updates:Record<string,unknown>[]=[];
  const profile={id,email:'staff@example.com',display_name:'Test staff',role:'cashier',is_active:true,
    created_at:new Date().toISOString(),updated_at:new Date().toISOString()};
  await page.route('**/functions/v1/manage-users/**',route=>{
    if(route.request().url().endsWith('/reconciliations')) {
      return route.fulfill({contentType:'application/json',body:'[]'});
    }
    if(route.request().method()==='PATCH'){
      const body=route.request().postDataJSON() as Record<string,unknown>;
      updates.push(body);
      if(typeof body.role==='string')profile.role=body.role;
      return route.fulfill({contentType:'application/json',body:JSON.stringify({success:true})});
    }
    return route.fulfill({contentType:'application/json',body:JSON.stringify({users:[
      {id,email:profile.email,profile,createdAt:profile.created_at,lastSignIn:null},
    ],nextPage:null})});
  });
  await login(page);
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'User Management' })).toBeVisible();
  await page.getByRole('button',{name:'التبديل إلى العربية',exact:true}).click();
  await expect(page.getByText(ar.users.managementNotice,{exact:true})).toBeVisible();
  await page.getByRole('row').filter({hasText:profile.email}).getByRole('button',{name:ar.common.edit,exact:true}).click();
  await expect(page.locator('#uf-password')).toBeVisible();
  await expect(page.locator('#uf-password')).toHaveAttribute('minlength', '12');
  await page.locator('#uf-password').fill('New-test-password-123');
  await page.locator('#uf-role').selectOption('manager');
  await page.getByRole('button',{name:ar.common.save,exact:true}).click();
  await expect(page.locator('#uf-password')).toHaveCount(0);
  expect(updates[0]).toMatchObject({id,password:'New-test-password-123',role:'manager'});
  await expect(page.getByText(ar.users.roles.manager,{exact:true})).toBeVisible();
  await page.getByRole('row').filter({hasText:profile.email}).getByRole('button',{name:ar.common.edit,exact:true}).click();
  await expect(page.locator('#uf-password')).toHaveValue('');
  await page.getByRole('button',{name:ar.common.save,exact:true}).click();
  await expect(page.locator('#uf-password')).toHaveCount(0);
  expect(updates).toHaveLength(2);
  expect(updates[1]).not.toHaveProperty('password');
});
