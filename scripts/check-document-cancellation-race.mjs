import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';

const container = process.argv[2] ?? '';
if (!/^casa-nova-sql-audit-[a-f0-9]{8}$/.test(container)) throw new Error('Expected a disposable audit container');
const inspect = JSON.parse(execFileSync('docker', ['inspect', container], { encoding: 'utf8' }))[0];
if (inspect.HostConfig.NetworkMode !== 'none' || !inspect.HostConfig.Tmpfs?.['/var/lib/postgresql/data']
  || inspect.Mounts.some(mount => mount.Type !== 'tmpfs')) throw new Error('Expected an isolated tmpfs database');
const run = promisify(execFile);
const args = sql => ['exec', container, 'psql', '-X', '-qAt', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', sql];
const query = sql => execFileSync('docker', args(sql), { encoding: 'utf8' }).trim();
const actor = randomUUID();
const orders = [randomUUID(), randomUUID()];
const operation = randomUUID();
query(`INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data,aud,role)
  VALUES('${actor}','${actor}@audit.invalid','{}','{}','authenticated','authenticated');
  UPDATE public.profiles SET role='manager',is_active=true WHERE id='${actor}';
  INSERT INTO public.purchase_orders(id,order_date,total_usd,total_syp,status,created_by)
  VALUES ${orders.map(id => `('${id}',current_date,0,0,'pending','${actor}')`).join(',')};`);
const cancel = async (order, id) => {
  const { stdout } = await run('docker', args(`BEGIN; SET LOCAL statement_timeout='15s';
    SET LOCAL request.jwt.claim.sub='${actor}'; SET LOCAL request.jwt.claim.role='authenticated';
    SET LOCAL ROLE authenticated; SELECT public.cancel_pending_purchase_order('${id}','${order}');
    SELECT pg_sleep(0.3); COMMIT;`));
  const result = stdout.split(/\r?\n/).find(line => line.startsWith('{'));
  if (!result) throw new Error('Missing cancellation response');
  return JSON.parse(result);
};
try {
  const replay = await Promise.all([cancel(orders[0], operation), cancel(orders[0], operation)]);
  assert.equal(replay[0].success, true);
  assert.deepEqual(replay[0], replay[1]);
  const race = await Promise.all([cancel(orders[1], randomUUID()), cancel(orders[1], randomUUID())]);
  assert.equal(race.filter(result => result.success).length, 1);
  assert.equal(query(`SELECT count(*) FROM public.business_operations WHERE actor_id='${actor}' AND operation_type='purchase_order_cancel'`), '2');
  assert.equal(query(`SELECT count(*) FROM public.purchase_orders WHERE created_by='${actor}' AND status='cancelled'`), '2');
  console.log('Cancellation replay and competing operations passed.');
} finally {
  query(`DELETE FROM public.business_operations WHERE actor_id='${actor}';
    DELETE FROM public.purchase_orders WHERE id IN ('${orders[0]}','${orders[1]}');
    DELETE FROM auth.users WHERE id='${actor}';`);
}
