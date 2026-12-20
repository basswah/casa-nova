import { z } from 'zod';
import { getOperationActor } from './operation-actor';

export const operationTypes = [
  'sale', 'sales_return', 'purchase_invoice', 'purchase_return',
  'purchase_return_void', 'stock_adjustment', 'consignment_settlement',
] as const;
export type OperationType = typeof operationTypes[number];

const recordSchema = z.object({
  version: z.literal(1),
  actorId: z.string().min(1),
  type: z.enum(operationTypes),
  id: z.string().min(1),
  payload: z.unknown(),
});
export type PendingOperation = z.infer<typeof recordSchema>;

export class OperationRejected extends Error {}
export class PendingStorageError extends Error {
  readonly resultConfirmed: boolean;
  constructor(message: string, resultConfirmed = false) {
    super(message);
    this.resultConfirmed = resultConfirmed;
  }
}
export class PendingOperationConflict extends Error {}

export const pendingOperationEvent = 'pending-operation-changed';
const storageKey = (actorId: string, type: OperationType) =>
  `casa-nova:pending:v1:${encodeURIComponent(actorId)}:${type}`;

const notify = (record: PendingOperation, outcome?: 'success' | 'rejected') => {
  window.dispatchEvent(new CustomEvent(pendingOperationEvent, {
    detail: { actorId: record.actorId, type: record.type, outcome },
  }));
};

export const readPendingOperation = (actorId: string, type: OperationType): PendingOperation | null => {
  try {
    const value = sessionStorage.getItem(storageKey(actorId, type));
    if (value === null) return null;
    const raw: unknown = JSON.parse(value);
    const parsed = recordSchema.safeParse(raw);
    if (!parsed.success || parsed.data.actorId !== actorId || parsed.data.type !== type
      || !Object.prototype.hasOwnProperty.call(raw, 'payload')) throw new Error('Invalid pending operation');
    return parsed.data;
  } catch {
    throw new PendingStorageError('Cannot read pending operations from session storage.');
  }
};

const beginOperation = (actorId: string, type: OperationType, payload: unknown): PendingOperation => {
  const existing = readPendingOperation(actorId, type);
  const serialized = JSON.stringify(payload);
  if (serialized === undefined) throw new PendingStorageError('Operation details cannot be stored.');
  if (existing) {
    if (JSON.stringify(existing.payload) !== serialized) {
      throw new PendingOperationConflict('The previous operation is unconfirmed. Retry it with the original details first.');
    }
    return existing;
  }
  const record: PendingOperation = { version: 1, actorId, type, id: crypto.randomUUID(), payload };
  try {
    const value = JSON.stringify(record);
    sessionStorage.setItem(storageKey(actorId, type), value);
    if (sessionStorage.getItem(storageKey(actorId, type)) !== value) throw new Error('Storage verification failed');
  } catch {
    throw new PendingStorageError('Cannot save the operation in session storage. No request was sent.');
  }
  return record;
};

export const finishPendingOperation = (record: PendingOperation, outcome: 'success' | 'rejected') => {
  try {
    const current = readPendingOperation(record.actorId, record.type);
    if (!current || current.id !== record.id) return;
    sessionStorage.removeItem(storageKey(record.actorId, record.type));
    if (sessionStorage.getItem(storageKey(record.actorId, record.type)) !== null) throw new Error('Removal failed');
  } catch {
    throw new PendingStorageError('The result is confirmed but the saved operation could not be removed. Check its status again.', true);
  }
  notify(record, outcome);
};

const inFlight = new Map<string, Promise<unknown>>();
export const isOperationInFlight = (actorId: string, type: OperationType) => inFlight.has(storageKey(actorId, type));

export const runPendingOperation = async <T,>(
  actorId: string, type: OperationType, payload: unknown, execute: (id: string) => Promise<T>,
  expectedId?: string,
): Promise<T> => {
  if (!actorId || getOperationActor() !== actorId) throw new Error('Sign in to continue this operation.');
  if (expectedId && readPendingOperation(actorId, type)?.id !== expectedId) {
    throw new PendingOperationConflict('This saved operation has already been resolved or replaced.');
  }
  const record = beginOperation(actorId, type, payload);
  const key = storageKey(actorId, type);
  const existing = inFlight.get(key);
  if (existing) return existing as Promise<T>;
  const request = (async () => {
    if (getOperationActor() !== actorId) throw new Error('The signed-in account changed.');
    try {
      const result = await execute(record.id);
      finishPendingOperation(record, 'success');
      return result;
    } catch (error) {
      if (error instanceof OperationRejected) finishPendingOperation(record, 'rejected');
      throw error;
    }
  })().finally(() => {
    inFlight.delete(key);
    notify(record);
  });
  inFlight.set(key, request);
  notify(record);
  return request;
};
