import { describe, expect, it } from 'vitest';
import { addCalendarDays, formatStoreDate } from '@/lib/store-day';

describe('store day calendar', () => {
  it('uses the Asia/Damascus date even when UTC is still the previous day', () => {
    expect(formatStoreDate(new Date('2026-12-20T22:30:00.000Z'))).toBe('2026-12-21');
    expect(formatStoreDate(new Date('2026-12-13T23:30:00.000Z'))).toBe('2026-12-14');
  });

  it('adds calendar days without depending on the machine timezone', () => {
    expect(addCalendarDays('2026-12-14', -7)).toBe('2026-12-07');
  });
});
