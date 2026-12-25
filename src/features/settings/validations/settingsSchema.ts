import { z } from 'zod';

/** Runtime validation for rows returned from the `settings` table. */
export const settingSchema = z.object({
  id: z.string(),
  key: z.string(),
  value: z.string(),
  updated_at: z.string(),
});

export const settingsSchema = z.array(settingSchema);

export type SettingRow = z.infer<typeof settingSchema>;

export const STORE_NAME_MAX = 120;
export const STORE_ADDRESS_MAX = 500;
export const MAX_EXCHANGE_RATE = 1_000_000_000;
export const storeInfoSchema = z.object({
  name: z.string().trim().min(1).max(STORE_NAME_MAX),
  address: z.string().trim().min(1).max(STORE_ADDRESS_MAX),
});
export const exchangeRateSchema = z.string().trim()
  .regex(/^\d+(?:\.\d{1,6})?$/)
  .transform(Number).pipe(z.number().finite().positive().max(MAX_EXCHANGE_RATE));
