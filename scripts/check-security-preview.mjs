import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { checkDeploymentHeaders } from './check-deployment-headers.mjs';

const root = await realpath(process.cwd());
const output = await mkdtemp(resolve(root, '.security-preview-'));
const port = 4186;
const origin = `http://127.0.0.1:${port}`;
let server;
try {
  // The preview uses mock Supabase routes from Playwright.
  process.env.VITE_SUPABASE_URL = 'http://127.0.0.1:54321';
  process.env.VITE_SUPABASE_ANON_KEY = 'test-anon-key';
  const config = JSON.parse(await readFile(resolve(root, 'vercel.json'), 'utf8'));
  const headers = Object.fromEntries(config.headers.find(rule => rule.source === '/(.*)').headers
    .map(({ key, value }) => [key, value]));
  const policy = headers['Content-Security-Policy-Report-Only'];
  // Enforce the candidate policy locally, allowing only the mock API origin.
  headers['Content-Security-Policy'] = policy.replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:54321");
  const { build, preview } = await import('vite');
  await build({ build: { outDir: output } });
  server = await preview({
    build: { outDir: output },
    preview: { host: '127.0.0.1', port, strictPort: true, headers },
  });
  const result = await checkDeploymentHeaders(origin);
  if (!result.passed) throw new Error(`Preview headers failed: ${JSON.stringify(result)}`);
  console.log('Local preview headers verified.');
  const exitCode = await new Promise((resolveExit, reject) => {
    const child = spawn(process.execPath, [
      resolve(root, 'node_modules/@playwright/test/cli.js'), 'test', 'e2e/security-headers.spec.ts', 'e2e/account-management.spec.ts',
      '--workers=1', '--reporter=line',
    ], {
      stdio: 'inherit',
      env: { ...process.env, CI: '', PLAYWRIGHT_PORT: String(port), PLAYWRIGHT_FRESH_BUILD: '', B04_SECURITY_PREVIEW: '1' },
    });
    child.on('error', reject);
    child.on('exit', code => resolveExit(code ?? 1));
  });
  if (exitCode !== 0) process.exitCode = exitCode;
} finally {
  if (server) await new Promise((done, reject) => server.httpServer.close(error => error ? reject(error) : done()));
  const target = await realpath(output);
  if (dirname(target) !== root || !basename(target).startsWith('.security-preview-')) {
    throw new Error('Refusing to remove an unexpected preview directory.');
  }
  await rm(target, { recursive: true, force: true });
}
