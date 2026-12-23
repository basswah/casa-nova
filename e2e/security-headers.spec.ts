import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { login } from './helpers/mockApp';
import { mockBusiness } from './helpers/mockBusiness';

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
  headers: { source: string; headers: { key: string; value: string }[] }[];
};
const netlify = readFileSync('netlify.toml', 'utf8');
const headers = Object.fromEntries(vercel.headers.find(h => h.source === '/(.*)')!.headers.map(h => [h.key, h.value]));

test('hosting configurations share security headers', () => {
  for (const [key, value] of Object.entries(headers)) {
    expect(netlify).toContain(`${key} = ${JSON.stringify(value)}`);
  }
  expect(headers['Content-Security-Policy-Report-Only']).toContain("frame-ancestors 'none'");
});

test('built app works under the proposed CSP with Supabase, images and local fonts', async ({ page }) => {
  // The mock Supabase server uses a local HTTP origin during browser tests.
  const policy = headers['Content-Security-Policy-Report-Only']
    .replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:54321");
  if (!process.env.B04_SECURITY_PREVIEW) await page.route(`http://127.0.0.1:${process.env.PLAYWRIGHT_PORT ?? 4174}/**`, async route => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch();
    return route.fulfill({ response, headers: {
      ...response.headers(), ...headers,
      'Content-Security-Policy-Report-Only': policy, 'Content-Security-Policy': policy,
    } });
  });
  await page.addInitScript(() => {
    const violations: string[] = [];
    Object.defineProperty(window, '__cspViolations', { value: violations });
    document.addEventListener('securitypolicyviolation', event => {
      if (event.disposition === 'enforce') {
        violations.push(`${event.violatedDirective} ${event.blockedURI} ${event.sourceFile}:${event.lineNumber}`);
      }
    });
  });
  await mockBusiness(page, 'admin');
  await page.route('https://example.supabase.co/storage/v1/object/public/**', route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>' }));
  await login(page);
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/inventory');
  await expect(page.getByText('Test lamp').first()).toBeVisible();
  expect(await page.evaluate(async () => (await document.fonts.load('16px "Lama Sans"')).length)).toBeGreaterThan(0);
  const imageLoaded = await page.evaluate(async () => {
    const image = new Image();
    image.src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
    await image.decode();
    return image.naturalWidth;
  });
  expect(imageLoaded).toBe(1);
  expect(await page.evaluate(async () => {
    const image = new Image();
    image.src = 'https://example.supabase.co/storage/v1/object/public/products/test.svg';
    await image.decode();
    return image.naturalWidth;
  })).toBe(2);
  expect(await page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations)).toEqual([]);
});
