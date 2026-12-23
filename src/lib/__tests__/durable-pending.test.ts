import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readPendingOperation, runPendingOperation, finishPendingOperation } from '../pending-operations';
import { reservePendingOperation } from '../pending-store';

const actor = vi.hoisted(() => ({ id: 'user-a' as string | null }));
vi.mock('../operation-actor', () => ({ getOperationActor: () => actor.id }));

describe('durable operation recovery', () => {
  beforeEach(async () => {
    actor.id = 'user-a';
    const record = await readPendingOperation('user-a', 'sale');
    if (record) await finishPendingOperation(record, 'rejected');
    sessionStorage.clear();
  });

  it('recovers the original ID after the tab session is lost', async () => {
    let original = '';
    await expect(runPendingOperation('user-a', 'sale', { quantity: 1 }, async id => {
      original = id;
      throw new Error('response lost');
    })).rejects.toThrow('response lost');
    sessionStorage.clear();
    const restored = await readPendingOperation('user-a', 'sale');
    expect(restored?.id).toBe(original);
    expect(restored?.state).toBe('unconfirmed');
    await runPendingOperation('user-a', 'sale', { quantity: 1 }, async id => {
      expect(id).toBe(original);
    });
  });

  it('reserves one ID across concurrent callers and rejects different details', async () => {
    let release!: () => void;
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    const execute = vi.fn(() => new Promise<void>(resolve => { release = resolve; started(); }));
    const first = runPendingOperation('user-a', 'sale', { quantity: 1 }, execute);
    const second = runPendingOperation('user-a', 'sale', { quantity: 2 }, execute);
    await expect(second).rejects.toThrow('unconfirmed');
    await ready;
    release();
    await first;
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('keeps records separate when accounts change', async () => {
    await expect(runPendingOperation('user-a', 'sale', { quantity: 1 }, async () => {
      throw new Error('lost');
    })).rejects.toThrow('lost');
    actor.id = 'user-b';
    expect(await readPendingOperation('user-b', 'sale')).toBeNull();
    expect((await readPendingOperation('user-a', 'sale'))?.actorId).toBe('user-a');
    await expect(runPendingOperation('user-a', 'sale', {}, async () => {})).rejects.toThrow('Sign in');
  });

  it('reserves the same ID in simultaneous storage transactions', async () => {
    const [first, second] = await Promise.all([
      reservePendingOperation('user-a', 'sale', { quantity: 1 }),
      reservePendingOperation('user-a', 'sale', { quantity: 1 }),
    ]);
    expect(first.id).toBe(second.id);
    await expect(reservePendingOperation('user-a', 'sale', { quantity: 2 })).rejects.toThrow('unconfirmed');
    await finishPendingOperation(first, 'success');
  });

  it('migrates a previous tab record without changing its ID', async () => {
    const record = { version: 1 as const, actorId: 'user-a', type: 'sale' as const, id: 'legacy-id', payload: { quantity: 1 } };
    const key = 'casa-nova:pending:v1:user-a:sale';
    sessionStorage.setItem(key, JSON.stringify(record));
    expect(await readPendingOperation('user-a', 'sale')).toEqual({ ...record, state: 'unconfirmed' });
    expect(sessionStorage.getItem(key)).toBeNull();
    await finishPendingOperation(record, 'success');
  });
});
