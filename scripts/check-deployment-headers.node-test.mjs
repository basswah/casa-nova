import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkDeploymentHeaders } from './check-deployment-headers.mjs';

test('checks configured headers on a successful response', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const headers = Object.fromEntries(config.headers.find(rule => rule.source === '/(.*)').headers.map(h => [h.key, h.value]));
  const result = await checkDeploymentHeaders('https://preview.example', async () => new Response(null, { headers }));
  assert.equal(result.passed, true);
  const missing = await checkDeploymentHeaders('https://preview.example', async () => new Response(null));
  assert.equal(missing.passed, false);
});

test('does not follow authentication redirects or accept URLs containing secrets', async () => {
  const result = await checkDeploymentHeaders('https://preview.example', async (_url, options) => {
    assert.equal(options.redirect, 'manual');
    return new Response(null, { status: 302, headers: { location: 'https://login.example' } });
  });
  assert.equal(result.passed, false);
  await assert.rejects(checkDeploymentHeaders('https://preview.example/?token=secret'));
});
