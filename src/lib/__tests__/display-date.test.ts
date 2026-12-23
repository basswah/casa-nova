import { describe, expect, it } from 'vitest';
import { formatStoreDisplayDate } from '../display-date';

describe('store display dates', () => {
  it('formats calendar dates without shifting them in the browser time zone', () => {
    for (const language of ['ar', 'en']) {
      const expected = new Intl.DateTimeFormat(language, {
        calendar: 'gregory', timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric',
      }).format(new Date('2026-12-20T12:00:00Z'));
      expect(formatStoreDisplayDate('2026-12-20', language)).toBe(expected);
    }
  });

  it('uses the Damascus day for timestamps and handles invalid dates', () => {
    expect(formatStoreDisplayDate('2026-12-20T22:30:00Z', 'en'))
      .toBe(formatStoreDisplayDate('2026-12-21', 'en'));
    expect(formatStoreDisplayDate('invalid', 'ar')).toBe('—');
  });
});
