export interface KeysetCursor {
  date: string;
  id: string;
}

export const fetchAllKeysetPages = async <T extends { id: string }>(
  fetchPage: (cursor: KeysetCursor | null, pageSize: number) => Promise<T[]>,
  getDate: (row: T) => string,
  pageSize = 500,
): Promise<T[]> => {
  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    throw new Error('Page size must be a positive integer');
  }

  const rows: T[] = [];
  let cursor: KeysetCursor | null = null;

  while (true) {
    const page = await fetchPage(cursor, pageSize);
    if (page.length > pageSize) throw new Error('Page exceeded requested size');
    rows.push(...page);
    if (page.length < pageSize) return rows;

    const last = page[page.length - 1];
    const nextCursor = { date: getDate(last), id: last.id };
    if (cursor && cursor.date === nextCursor.date && cursor.id === nextCursor.id) {
      throw new Error('Keyset pagination cursor did not advance');
    }
    cursor = nextCursor;
  }
};
