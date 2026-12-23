import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';

// Synthetic examples. No network or database connection.
const instant = new Date('2026-12-20T22:30:00Z');
const utcDate = instant.toISOString().slice(0, 10);
const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Damascus', year: 'numeric', month: '2-digit', day: '2-digit',
}).formatToParts(instant);
const part = name => parts.find(item => item.type === name)?.value;
const storeDate = `${part('year')}-${part('month')}-${part('day')}`;
assert.notEqual(utcDate, storeDate);
console.log('Purchase date UTC / Damascus:', utcDate, storeDate);

const quantity = 3;
const unitSyp = 1.4;
const rate = 1;
const displayed = Math.round(quantity * unitSyp * rate);
const submitted = quantity * Math.round(unitSyp * rate);
assert.notEqual(displayed, submitted);
console.log('Purchase SYP displayed / submitted:', displayed, submitted);

const cache = new QueryClient();
cache.setQueryData(['dashboard'], { lowStockCount: 1 });
cache.setQueryData(['products'], []);
cache.setQueryData(['pos-products'], []);
// Matches the invalidations in usePurchaseReturns.
await cache.invalidateQueries({ queryKey: ['products'], refetchType: 'none' });
await cache.invalidateQueries({ queryKey: ['pos-products'], refetchType: 'none' });
assert.equal(cache.getQueryState(['dashboard']).isInvalidated, false);
console.log('Dashboard invalidated after purchase return:', cache.getQueryState(['dashboard']).isInvalidated);
cache.clear();

// Model PostgreSQL numeric(12,2) assignment for positive amounts in microdollars.
const roundCents = micros => Math.floor((micros + 5000) / 10000) * 10000;
const unitMicros = 333333;
const header = roundCents(roundCents(3 * unitMicros) - unitMicros);
const afterSecondReturn = roundCents(header - unitMicros);
const remainingLine = roundCents(unitMicros);
assert.notEqual(afterSecondReturn, remainingLine);
console.log('Modeled header / remaining line USD:', afterSecondReturn / 1e6, remainingLine / 1e6);
