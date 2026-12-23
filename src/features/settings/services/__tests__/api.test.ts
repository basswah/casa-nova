import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveSettings, SettingsWriteRejected } from '../api';
const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: db }));

describe('guarded settings writes', () => {
  beforeEach(() => vi.resetAllMocks());
  it('sends the operation ID and expected values in one request', async () => {
    db.rpc.mockResolvedValue({ data: { success: true, count: 7 }, error: null });
    const input = { values: { exchange_rate: '13000' }, expected: { exchange_rate: '12500' } };
    expect(await saveSettings('operation', input)).toBe(7);
    expect(db.rpc).toHaveBeenCalledExactlyOnceWith('save_settings_v2', {
      p_operation_id: 'operation', p_values: input.values, p_expected: input.expected,
    });
    expect(db.from).not.toHaveBeenCalled();
  });
  it('distinguishes a rejected write from an uncertain response', async () => {
    const input = { values: { store_name: 'Shop', store_address: 'Street' }, expected: { store_name: 'Old', store_address: '' } };
    db.rpc.mockResolvedValueOnce({ data: { success: false, error: 'Settings changed elsewhere' }, error: null });
    await expect(saveSettings('operation', input)).rejects.toBeInstanceOf(SettingsWriteRejected);
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Network error' } });
    await expect(saveSettings('operation', input)).rejects.not.toBeInstanceOf(SettingsWriteRejected);
  });
  it('rejects malformed success responses', async () => {
    db.rpc.mockResolvedValue({ data: { success: true }, error: null });
    await expect(saveSettings('operation', { values: {}, expected: {} })).rejects.toThrow();
  });
});
