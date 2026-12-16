import { describe, expect, it, vi } from 'vitest';
import { fetchAllKeysetPages, type KeysetCursor } from '@/lib/keyset-pagination';

interface TestRow {
  id: string;
  business_date: string;
}

const descending = (a: TestRow, b: TestRow) =>
  b.business_date.localeCompare(a.business_date) || b.id.localeCompare(a.id);

describe('fetchAllKeysetPages', () => {
  it('collects all 1,001 rows without gaps or duplicates when dates tie', async () => {
    const rows = Array.from({ length: 1001 }, (_, index) => ({
      id: `row-${String(index).padStart(4, '0')}`,
      business_date: `2026-12-${String(14 - Math.floor(index / 100)).padStart(2, '0')}`,
    })).sort(descending);

    const fetchPage = vi.fn(async (cursor: KeysetCursor | null, pageSize: number) => {
      const afterCursor = cursor
        ? rows.filter(row => row.business_date < cursor.date ||
          (row.business_date === cursor.date && row.id < cursor.id))
        : rows;
      return afterCursor.slice(0, pageSize);
    });

    const result = await fetchAllKeysetPages<TestRow>(fetchPage, row => row.business_date, 73);

    expect(result).toHaveLength(1001);
    expect(new Set(result.map(row => row.id)).size).toBe(1001);
    expect(result.map(row => row.id)).toEqual(rows.map(row => row.id));
    expect(fetchPage).toHaveBeenCalledTimes(14);
  });

  it('stops cleanly on an empty first page and propagates page errors', async () => {
    await expect(fetchAllKeysetPages<TestRow>(async () => [], row => row.business_date))
      .resolves.toEqual([]);
    await expect(fetchAllKeysetPages<TestRow>(async () => { throw new Error('network'); }, row => row.business_date))
      .rejects.toThrow('network');
  });
});
