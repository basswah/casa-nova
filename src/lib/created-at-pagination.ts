import type { KeysetCursor } from './keyset-pagination';

// Both columns are ordered descending. The ID breaks timestamp ties.
export const createdAtCursorFilter = (cursor: KeysetCursor) =>
  `created_at.lt.${cursor.date},and(created_at.eq.${cursor.date},id.lt.${cursor.id})`;
