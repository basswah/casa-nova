import { supabase } from '@/lib/supabase';
import { withTimeout, DEFAULT_TIMEOUT_MS, HEAVY_TIMEOUT_MS } from '@/lib/supabase-utils';
import { settingsSchema } from '@/features/settings/validations/settingsSchema';
import type { Setting } from '@/types/settings';
import { z } from 'zod';
import { OperationRejected } from '@/lib/use-retryable-operation';

export class SettingsWriteRejected extends OperationRejected {}

export type SettingsWrite = { values: Record<string, string>; expected: Record<string, string> };
export const saveSettings = async (operationId: string, input: SettingsWrite): Promise<number> => {
  const { data, error } = await withTimeout(
    supabase.rpc('save_settings_v2', { p_operation_id: operationId, p_values: input.values, p_expected: input.expected }),
    HEAVY_TIMEOUT_MS, 'Save settings',
  );
  if (error) throw new Error(error.message);
  const result = z.object({ success: z.boolean(), count: z.number().int().nonnegative().optional(), error: z.string().optional() }).parse(data);
  if (!result.success) throw new SettingsWriteRejected(result.error || 'Settings rejected');
  if (result.count === undefined) throw new Error('Invalid settings response');
  return result.count;
};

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

