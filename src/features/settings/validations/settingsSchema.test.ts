import { describe, expect, it } from 'vitest';
import { exchangeRateSchema, storeInfoSchema } from './settingsSchema';

describe('settings validation', () => {
  it('accepts positive rates within the supported precision and range', () => {
    expect(exchangeRateSchema.parse(' 0.000001 ')).toBe(0.000001);
    expect(exchangeRateSchema.parse('1000000000')).toBe(1000000000);
    for (const value of ['', '0', '-1', '1e4', '1.1234567', '1000000001']) {
      expect(exchangeRateSchema.safeParse(value).success).toBe(false);
    }
  });

  it('requires a name and address within the supported limits', () => {
    expect(storeInfoSchema.parse({ name: ' Store ', address: ' Address ' }))
      .toEqual({ name: 'Store', address: 'Address' });
    for (const value of [
      { name: ' ', address: 'Address' }, { name: 'Store', address: '' },
      { name: 'x'.repeat(121), address: 'Address' }, { name: 'Store', address: 'x'.repeat(501) },
    ]) expect(storeInfoSchema.safeParse(value).success).toBe(false);
  });
});
