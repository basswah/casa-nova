import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';

const container = process.argv[2] ?? '';
if (!/^casa-nova-sql-audit-[a-f0-9]{8}$/.test(container)) {
  throw new Error('Provide the name of the disposable SQL audit container.');
}
const inspect = JSON.parse(execFileSync('docker', ['inspect', container], { encoding: 'utf8' }))[0];
if (inspect.HostConfig.NetworkMode !== 'none'
  || !inspect.HostConfig.Tmpfs?.['/var/lib/postgresql/data']
  || inspect.Mounts.some(mount => mount.Type !== 'tmpfs')) {
  throw new Error('The audit container must have no network or shared mounts and use tmpfs for PostgreSQL.');
}
const run = promisify(execFile);
const args = sql => ['exec', container, 'psql', '-X', '-qAt', '-U', 'postgres', '-d', 'postgres',
  '-v', 'ON_ERROR_STOP=1', '-c', sql];
const query = sql => execFileSync('docker', args(sql), { encoding: 'utf8' }).trim();
const actor = randomUUID();
const product = randomUUID();
const replayProduct = randomUUID();
query(`
  INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data,aud,role)
  VALUES('${actor}','${actor}@audit.invalid','{}','{}','authenticated','authenticated');
  UPDATE public.profiles SET role='manager',is_active=true WHERE id='${actor}';
  INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity,is_consignment)
  VALUES('${product}','Concurrency audit',1,1,1,1,1,false),
        ('${replayProduct}','Replay audit',1,1,1,1,2,false);
`);
const sell = async (productId, operationId) => {
  const sql = `BEGIN;
    SET LOCAL statement_timeout='15s';
    SET LOCAL request.jwt.claim.sub='${actor}';
    SET LOCAL request.jwt.claim.role='authenticated';
    SET LOCAL ROLE authenticated;
    SELECT public.complete_sale_v2('${operationId}',
      '[{"product_id":"${productId}","quantity":1,"unit_price_usd":1,"unit_price_syp":1}]');
    SELECT pg_sleep(0.4);
    COMMIT;`;
  const { stdout } = await run('docker', args(sql));
  const line = stdout.split(/\r?\n/).find(value => value.startsWith('{'));
  if (!line) throw new Error('Missing sale response');
  return JSON.parse(line);
};
const race = await Promise.all([sell(product, randomUUID()), sell(product, randomUUID())]);
assert.equal(race.filter(result => result.success).length, 1);
assert.equal(query(`SELECT quantity FROM public.products WHERE id='${product}'`), '0');
const operation = randomUUID();
const replay = await Promise.all([sell(replayProduct, operation), sell(replayProduct, operation)]);
assert.equal(replay[0].success, true);
assert.deepEqual(replay[0], replay[1]);
assert.equal(query(`SELECT quantity FROM public.products WHERE id='${replayProduct}'`), '1');
console.log('Concurrent stock race: one sale committed, stock 0.');
console.log('Concurrent replay: same result, one deduction, stock 1.');

const products = [randomUUID(), randomUUID()];
query(`INSERT INTO public.products(id,name,price_usd,price_syp,cost_usd,cost_syp,quantity,is_consignment)
  VALUES ${products.map(id => `('${id}','Return race',1,1,1,1,4,false)`).join(',')};`);
const asActor = statement => `BEGIN;
  SET LOCAL request.jwt.claim.sub='${actor}';
  SET LOCAL request.jwt.claim.role='authenticated';
  SET LOCAL ROLE authenticated;
  ${statement}
  COMMIT;`;
const jsonResult = output => {
  const line = output.split(/\r?\n/).find(value => value.startsWith('{'));
  if (!line) throw new Error('Missing JSON result');
  return JSON.parse(line);
};
const lines = JSON.stringify(products.map(product_id => ({
  product_id, quantity: 1, unit_price_usd: 1, unit_price_syp: 1,
})));
const orders = [0, 1].map(() => jsonResult(query(asActor(
  `SELECT public.complete_sale_v2('${randomUUID()}','${lines}');`
))));
assert.ok(orders.every(order => order.success));
const orderItems = orders.map(order => JSON.parse(query(
  `SELECT jsonb_agg(jsonb_build_object('item_id',id,'product_id',product_id,'quantity',1)
    ORDER BY product_id) FROM public.sales_order_items WHERE so_id='${order.order_id}'`
)));
// Delay updates only in this isolated container to make opposite lock orders reproducible.
query(`CREATE FUNCTION public.audit_delay() RETURNS trigger LANGUAGE plpgsql AS
  'BEGIN PERFORM pg_sleep(0.35); RETURN NEW; END';
  CREATE TRIGGER audit_delay BEFORE UPDATE OF quantity ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.audit_delay();`);
try {
  const returned = await Promise.all(orders.map(async (order, index) => {
    const items = index ? [...orderItems[index]].reverse() : orderItems[index];
    const sql = asActor(`SELECT public.create_return_v2('${randomUUID()}','${order.order_id}',
      'audit','${JSON.stringify(items)}');`);
    const { stdout } = await run('docker', args(sql));
    return jsonResult(stdout);
  }));
  console.log('Opposite-order returns:', JSON.stringify(returned));
  assert.ok(returned.every(result => result.success), 'both returns must commit');
  for (const id of products) {
    assert.equal(query(`SELECT quantity FROM public.products WHERE id='${id}'`), '4');
  }
} finally {
  query('DROP TRIGGER audit_delay ON public.products; DROP FUNCTION public.audit_delay();');
}

const initialRate = query("SELECT value FROM public.settings WHERE key='exchange_rate'");
const saveRate = async (rate, operationId) => {
  const sql = asActor(`SELECT public.save_settings_v2('${operationId}',
    '{"exchange_rate":"${rate}"}','{"exchange_rate":"${initialRate}"}');
    SELECT pg_sleep(0.4);`);
  const { stdout } = await run('docker', args(sql));
  return jsonResult(stdout);
};
const rateRace = await Promise.all([
  saveRate(Number(initialRate) + 1, randomUUID()),
  saveRate(Number(initialRate) + 2, randomUUID()),
]);
assert.equal(rateRace.filter(result => result.success).length, 1, 'only one stale settings write can commit');
assert.equal(rateRace.filter(result => result.error === 'Settings changed elsewhere').length, 1);
console.log('Concurrent settings writes: one committed, one rejected as stale.');
// Fixtures live only in the disposable tmpfs-backed container.
