import { supabase } from '@/lib/supabase';
import { toSingle, withTimeout, DEFAULT_TIMEOUT_MS, HEAVY_TIMEOUT_MS } from '@/lib/supabase-utils';
import { settingsSchema, settingSchema } from '@/features/settings/validations/settingsSchema';
import type { Setting } from '@/types/settings';

export const fetchAllSettings = async (): Promise<Setting[]> => {
  const { data, error } = await withTimeout(
    supabase.from('settings').select('*'),
    DEFAULT_TIMEOUT_MS,
    'Fetch settings',
  );
  if (error) throw new Error(error.message);
  const parsed = settingsSchema.safeParse(data);
  if (!parsed.success) throw new Error('Malformed settings data');
  return parsed.data as Setting[];
};

export const upsertSetting = async (key: string, value: string): Promise<Setting> => {
  const { data, error } = await withTimeout(
    supabase
      .from('settings')
      .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' })
      .select()
      .single(),
    DEFAULT_TIMEOUT_MS,
    'Upsert setting',
  );
  if (error) throw new Error(error.message);
  return toSingle(data, settingSchema);
};

export const setExchangeRate = async (newRate: number): Promise<number> => {
  if (!Number.isFinite(newRate) || newRate <= 0) throw new Error('Exchange rate must be a finite positive number');
  const { data, error } = await withTimeout(
    supabase.rpc('set_exchange_rate', { p_rate: newRate }),
    HEAVY_TIMEOUT_MS,
    'Update exchange rate and product prices',
  );
  if (error) throw new Error(error.message);
  if (typeof data !== 'number' || !Number.isInteger(data) || data < 0) {
    throw new Error('Invalid exchange rate update response');
  }
  return data;
};
