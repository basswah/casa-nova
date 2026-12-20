import type { ZodSchema } from 'zod';

/**
 * Safely cast Supabase query result to an array, optionally validating
 * each item against a Zod schema at runtime.
 */
export function toArray<T>(data: unknown, schema?: ZodSchema<T>): T[] {
  if (!Array.isArray(data)) throw new Error('Invalid database response. Expected an array.');
  if (!schema) return data as T[];
  return schema.array().parse(data);
}

/**
 * Safely cast Supabase query result to a single object, optionally
 * validating against a Zod schema at runtime.
 */
export function toSingle<T>(data: unknown, schema?: ZodSchema<T>): T {
  if (!schema) return data as T;
  return schema.parse(data);
}

/** Default timeout for standard Supabase requests (ms). */
export const DEFAULT_TIMEOUT_MS = 15000;
/** Timeout for heavier operations (bulk updates, multi-step RPCs). */
export const HEAVY_TIMEOUT_MS = 30000;

/**
 * Races a promise against a timeout so hung network requests reject cleanly
 * instead of leaving the UI stuck forever.
 */
export async function withTimeout<T>(
  promise: PromiseLike<T>,
  ms: number = DEFAULT_TIMEOUT_MS,
  label = 'Request',
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
