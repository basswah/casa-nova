import { getOperationActor } from './operation-actor';
import {
  reservePendingOperation, removePendingOperation, PendingStorageError, PendingOperationConflict,
  type PendingOperation, type OperationType,
} from './pending-store';
export {
  operationTypes, readPendingOperation, PendingStorageError, PendingOperationConflict,
  type PendingOperation, type OperationType,
} from './pending-store';

export class OperationRejected extends Error {}
export const pendingOperationEvent = 'pending-operation-changed';
const channel = typeof window !== 'undefined' && typeof window.BroadcastChannel === 'function'
  ? new window.BroadcastChannel('casa-nova-pending-events') : null;
type Change = { actorId: string; type: OperationType; outcome?: 'success' | 'rejected'; remote?: boolean };
const dispatch = (detail: Change) => window.dispatchEvent(new CustomEvent(pendingOperationEvent, { detail }));
if (channel) channel.onmessage = event => {
  const detail = event.data as Partial<Change> | null;
  if (detail && typeof detail.actorId === 'string' && typeof detail.type === 'string') dispatch({ ...detail, remote: true } as Change);
};
const notify = (record: PendingOperation, outcome?: Change['outcome']) => {
  const detail = { actorId: record.actorId, type: record.type, outcome };
  dispatch(detail);
  channel?.postMessage(detail);
};
const keyFor = (actorId: string, type: OperationType) => `${actorId}:${type}`;
const inFlight = new Map<string, { payload: string; promise: Promise<unknown> }>();
export const isOperationInFlight = (actorId: string, type: OperationType) => inFlight.has(keyFor(actorId, type));

export const finishPendingOperation = async (record: PendingOperation, outcome: 'success' | 'rejected') => {
  try { await removePendingOperation(record); }
  catch { throw new PendingStorageError('The result is confirmed but the saved operation could not be removed. Check its status again.', true); }
  notify(record, outcome);
};

export const runPendingOperation = async <T,>(
  actorId: string, type: OperationType, payload: unknown, execute: (id: string) => Promise<T>,
  expectedId?: string,
): Promise<T> => {
  if (!actorId || getOperationActor() !== actorId) throw new Error('Sign in to continue this operation.');
  const key = keyFor(actorId, type);
  const serialized = JSON.stringify(payload);
  const active = inFlight.get(key);
  if (active) {
    if (active.payload !== serialized || expectedId) {
      throw new PendingOperationConflict('The previous operation is unconfirmed. Retry it with the original details first.');
    }
    return active.promise as Promise<T>;
  }
  let record: PendingOperation | undefined;
  // Defer work until the in-flight entry is visible to simultaneous callers.
  const promise = Promise.resolve().then(async () => {
    record = await reservePendingOperation(actorId, type, payload, expectedId);
    if (getOperationActor() !== actorId) throw new Error('The signed-in account changed.');
    notify(record);
    try {
      const result = await execute(record.id);
      await finishPendingOperation(record, 'success');
      return result;
    } catch (error) {
      if (error instanceof OperationRejected) await finishPendingOperation(record, 'rejected');
      throw error;
    }
  }).finally(() => {
    inFlight.delete(key);
    if (record) notify(record);
  });
  inFlight.set(key, { payload: serialized, promise });
  return promise;
};
