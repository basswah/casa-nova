import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export async function checkDeploymentHeaders(address, fetcher = fetch) {
  const url = new URL(address);
  if (url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) {
    throw new Error('Use an HTTPS URL without credentials, query parameters, or fragments.');
  }
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const expected = config.headers.find(rule => rule.source === '/(.*)').headers;
  const response = await fetcher(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(15000) });
  await response.body?.cancel();
  if (response.status < 200 || response.status >= 300) {
    return { status: response.status, passed: false, issue: 'Page unavailable or redirected; check preview access.', checks: [] };
  }
  const checks = expected.map(({ key, value }) => ({
    header: key, matches: response.headers.get(key)?.trim() === value,
  }));
  return { status: response.status, passed: checks.every(check => check.matches), checks };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (!process.argv[2]) throw new Error('Usage: node scripts/check-deployment-headers.mjs <preview-url>');
    const result = await checkDeploymentHeaders(process.argv[2]);
    console.log(JSON.stringify(result, null, 2));
    if (!result.passed) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Header check failed.');
    process.exitCode = 1;
  }
}
