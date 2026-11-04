import { readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

// Uses disposable, uniquely named fixtures. No emails are sent. Never log keys,
// passwords, sessions or real staff records. Cleanup runs even on failure.
const env = Object.fromEntries(readFileSync('.env','utf8').split(/\r?\n/)
  .filter(line => /^\w+=/.test(line)).map(line => {
    const i = line.indexOf('=');
    return [line.slice(0,i),line.slice(i+1).trim().replace(/^['"]|['"]$/g,'')];
  }));
const url = env.VITE_SUPABASE_URL;
const anonKey = env.VITE_SUPABASE_ANON_KEY;
if (new URL(url).hostname !== 'zhdvyvazcatflllvvwno.supabase.co') throw new Error('Unexpected project');
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const service = createClient(url,env.SUPABASE_SERVICE_ROLE_KEY,options);
const anonymous = createClient(url,anonKey,options);
const users = [];
const orders = [];
const productId = randomUUID();
const runId = randomUUID();
let passed = 0;
function check(ok, label) {
  if (!ok) throw new Error(`FAILED: ${label}`);
  passed++;
  console.log(`PASS: ${label}`);
}
function requireSuccess(result, label) {
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  return result.data;
}
async function edge(token, action, method = 'GET', body) {
  const response = await fetch(`${url}/functions/v1/manage-users/${action}`, {
    method, signal: AbortSignal.timeout(20000),
    headers: { apikey: anonKey, Authorization: `Bearer ${token}`,
      Origin: 'https://casa-nova-jade.vercel.app', 'Content-Type':'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, data: await response.json(), origin: response.headers.get('access-control-allow-origin') };
}
async function signIn(email,password) {
  const client = createClient(url,anonKey,options);
  const data = requireSuccess(await client.auth.signInWithPassword({email,password}), 'Test sign in');
  return { client, token: data.session.access_token };
}
try {
  const existingAdmin = requireSuccess(await service.from('profiles').select('id')
    .eq('role','admin').eq('is_active',true).limit(1).single(),'Find active admin');
  const password = randomBytes(36).toString('base64url');
  const adminEmail = `security-${runId}@security-test.invalid`;
  const created = requireSuccess(await service.auth.admin.createUser({ email:adminEmail,password,
    email_confirm:true, user_metadata:{role:'admin',is_active:true} }), 'Create disposable admin');
  users.push(created.user.id);
  const signupProfile = requireSuccess(await service.from('profiles').select('role,is_active')
    .eq('id',created.user.id).single(),'Read initial profile');
  check(signupProfile.role==='cashier' && !signupProfile.is_active,'signup metadata cannot grant privileges');
  requireSuccess(await service.rpc('admin_update_profile',{p_actor_id:existingAdmin.id,
    p_user_id:created.user.id,p_role:'admin',p_is_active:true}),'Provision disposable admin');
  const admin = await signIn(adminEmail,password);
  const listing = await edge(admin.token,'users');
  check(listing.status===200 && Array.isArray(listing.data),'real admin JWT can use account management');
  check(listing.origin==='https://casa-nova-jade.vercel.app','production origin accepted by CORS');

  const cashierEmail = `security-cashier-${runId}@security-test.invalid`;
  const provisioned = await edge(admin.token,'create-user','POST',{
    email:cashierEmail,password,displayName:'Temporary security test',role:'cashier',
  });
  check(provisioned.status===201 && provisioned.data.id,'admin endpoint creates an active cashier');
  users.push(provisioned.data.id);
  const cashier = await signIn(cashierEmail,password);
  check((await edge(cashier.token,'users')).status===403,'cashier cannot list accounts');
  check((await edge(cashier.token,'update-user','PATCH',{id:provisioned.data.id,role:'admin'})).status===403,'cashier cannot promote through Edge Function');
  check(Boolean((await cashier.client.from('profiles').update({role:'admin'}).eq('id',provisioned.data.id)).error),'cashier cannot promote through direct API');
  check(Boolean((await cashier.client.from('products').select('cost_usd').limit(1)).error),'cashier cannot read cost columns');
  const suppliers = await cashier.client.from('suppliers').select('id');
  check(!suppliers.error && suppliers.data.length===0,'cashier cannot read supplier rows');
  check(Boolean((await cashier.client.rpc('manager_product_data',{p_product_ids:[]})).error),'cashier cannot call manager product RPC');
  check(Boolean((await anonymous.from('products').select('id').limit(1)).error),'anonymous catalog read denied');

  const inserted = await admin.client.from('products').insert({id:productId,name:`Security test ${runId}`,
    price_usd:10,price_syp:100000,cost_usd:4,cost_syp:40000,quantity:10}).select('id').single();
  check(!inserted.error,'admin inventory write remains functional');
  const sale = requireSuccess(await cashier.client.rpc('complete_sale',{p_total_usd:0,p_total_syp:0,
    p_items:[{product_id:productId,quantity:1,unit_price_usd:10,unit_price_syp:100000}],p_payment_method:'cash'}),'Cashier checkout');
  check(sale.success,'cashier checkout remains functional');
  orders.push(sale.order_id);
  const header = requireSuccess(await cashier.client.from('sales_orders').select('total_usd,total_syp')
    .eq('id',sale.order_id).single(),'Read sale');
  check(header.total_usd===10 && header.total_syp===100000,'forged checkout totals are replaced by stored line totals');
  const line = requireSuccess(await cashier.client.from('sales_order_items').select('id,product_id')
    .eq('so_id',sale.order_id).single(),'Read sale line');
  const returned = requireSuccess(await cashier.client.rpc('create_return',{p_so_id:sale.order_id,p_reason:'Security test',
    p_items:[{item_id:line.id,product_id:productId,quantity:1}]}),'Cashier return');
  check(returned.success,'cashier returns remain functional');
  const twice = requireSuccess(await cashier.client.rpc('create_return',{p_so_id:sale.order_id,p_reason:'Security test',
    p_items:[{item_id:line.id,product_id:productId,quantity:1}]}),'Repeated return');
  check(!twice.success,'a returned item cannot be refunded again');

  const managerChange = await edge(admin.token,'update-user','PATCH',{id:provisioned.data.id,role:'manager'});
  check(managerChange.status===200,'admin role changes work and do not require a new user JWT');
  const details = await cashier.client.rpc('manager_product_data',{p_product_ids:[productId]});
  check(!details.error && details.data[0].cost_usd===4,'manager role reads costs through the guarded RPC');
  check((await edge(cashier.token,'users')).status===403,'manager cannot administer accounts');
  const disabled = await edge(admin.token,'update-user','PATCH',{id:provisioned.data.id,isActive:false});
  check(disabled.status===200,'admin can disable a cashier or manager');
  const blocked = await cashier.client.from('products').select('id').eq('id',productId);
  check(!blocked.error && blocked.data.length===0,'disabling access blocks existing JWT data reads immediately');
  check(Boolean((await cashier.client.rpc('manager_product_data',{p_product_ids:[productId]})).error),'disabled account cannot use manager RPC');
  console.log(JSON.stringify({passed,project:'casa-nova-pos',mode:'real HTTP and JWT'}));
} finally {
  const cleanupErrors = [];
  if (users.length) {
    const result = await service.from('sales_orders').delete().in('created_by',users);
    if (result.error) cleanupErrors.push(result.error.message);
  }
  const product = await service.from('products').delete().eq('id',productId);
  if (product.error) cleanupErrors.push(product.error.message);
  if (users.length) {
    const audit = await service.from('account_access_audit').delete().in('target_id',users);
    if (audit.error) cleanupErrors.push(audit.error.message);
  }
  for (const id of users.reverse()) {
    const result = await service.auth.admin.deleteUser(id);
    if (result.error) cleanupErrors.push(result.error.message);
  }
  if (cleanupErrors.length) throw new Error(`Test cleanup incomplete: ${cleanupErrors.join('; ')}`);
  console.log('Disposable test users and business rows removed.');
}
