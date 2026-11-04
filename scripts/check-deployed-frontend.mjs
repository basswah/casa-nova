const origin = 'https://casa-nova-jade.vercel.app';
const html = await (await fetch(origin, {signal:AbortSignal.timeout(15000)})).text();
const main = html.match(/<script[^>]+src="([^"]+\.js)"/i)?.[1];
if (!main) throw new Error('No deployed module found');
const mainCode = await (await fetch(new URL(main,origin),{signal:AbortSignal.timeout(15000)})).text();
const assets = [...mainCode.matchAll(/(?:assets\/)?(?:InventoryPage|PurchaseOrdersPage|index|useProducts)[A-Za-z0-9_.-]*\.js/g)].map(match=>match[0]);
const unique = [...new Set(assets)].slice(0,12);
const results = await Promise.all(unique.map(async asset => {
  const path = asset.startsWith('assets/') ? asset : `assets/${asset}`;
  const code = await (await fetch(new URL(path,origin),{signal:AbortSignal.timeout(15000)})).text();
  return {asset:path,managerProductRpc:code.includes('manager_product_data'),directFullProductRead:/from\(["']products["']\)\.select\(["']\*["']/.test(code)};
}));
console.log(JSON.stringify({site:origin,main,mainHasManagerRpc:mainCode.includes('manager_product_data'),assets:results},null,2));
