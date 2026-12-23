// Verify the browser storage boundary with a synthetic, intercepted origin.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext();
  await context.route('http://localhost:49287/**', route => route.fulfill({
    status: 200, contentType: 'text/html', body: '<!doctype html><title>Storage audit</title>',
  }));
  const first = await context.newPage();
  const second = await context.newPage();
  await Promise.all([first.goto('http://localhost:49287/'), second.goto('http://localhost:49287/')]);
  await first.evaluate(() => sessionStorage.setItem('pending', 'synthetic-operation'));
  assert.equal(await second.evaluate(() => sessionStorage.getItem('pending')), null);
  const reserve = page => page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('audit-pending', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('operations');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('operations', 'readwrite');
      const store = tx.objectStore('operations');
      const get = store.get('actor:sale');
      let id;
      get.onsuccess = () => {
        id = get.result ?? crypto.randomUUID();
        if (!get.result) store.put(id, 'actor:sale');
      };
      tx.oncomplete = () => { db.close(); resolve(id); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }));
  const [a, b] = await Promise.all([reserve(first), reserve(second)]);
  assert.equal(a, b);
  await first.close();
  await second.close();
  const replacement = await context.newPage();
  await replacement.goto('http://localhost:49287/');
  assert.equal(await reserve(replacement), a);
  console.log('IndexedDB reservations survive tab closure and agree across tabs.');
} finally {
  await browser.close();
}
