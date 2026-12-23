import { z } from 'zod';

export const operationTypes = [
  'sale', 'sales_return', 'purchase_invoice', 'purchase_return',
  'purchase_return_void', 'purchase_order_cancel', 'stock_adjustment', 'consignment_settlement',
  'supplier_create', 'settings_write', 'account_create',
] as const;
export type OperationType = typeof operationTypes[number];

const recordSchema = z.object({
  version: z.literal(1), actorId: z.string().min(1), type: z.enum(operationTypes),
  id: z.string().min(1), payload: z.unknown(), state: z.literal('unconfirmed').optional(),
}).refine(record => Object.prototype.hasOwnProperty.call(record, 'payload'));
export type PendingOperation = z.infer<typeof recordSchema>;

export class PendingStorageError extends Error {
  readonly resultConfirmed: boolean;
  constructor(message: string, resultConfirmed = false) { super(message); this.resultConfirmed = resultConfirmed; }
}
export class PendingOperationConflict extends Error {}

const keyFor = (actorId: string, type: OperationType) => `${encodeURIComponent(actorId)}:${type}`;
const legacyKey = (actorId: string, type: OperationType) =>
  `casa-nova:pending:v1:${encodeURIComponent(actorId)}:${type}`;
let connection: Promise<IDBDatabase> | undefined;

const openStore = (): Promise<IDBDatabase> => {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('casa-nova-pending', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('operations');
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Pending storage is blocked.'));
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connection = undefined; };
        resolve(db);
      };
    }).catch(error => { connection = undefined; throw error; });
  }
  return connection;
};

// Read and modify in one readwrite transaction. IndexedDB serializes these
// transactions across tabs, including the first reservation for a key.
const transact = async <T,>(
  actorId: string, type: OperationType,
  change: (record: PendingOperation | null) => { value: T; next?: PendingOperation | null },
): Promise<T> => {
  try {
    const oldValue = sessionStorage.getItem(legacyKey(actorId, type));
    const legacy = oldValue === null ? null : {
      ...recordSchema.parse(JSON.parse(oldValue) as unknown), state: 'unconfirmed' as const,
    };
    if (legacy && (legacy.actorId !== actorId || legacy.type !== type)) throw new Error('Invalid legacy record');
    const db = await openStore();
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('operations', 'readwrite');
      const store = transaction.objectStore('operations');
      const key = keyFor(actorId, type);
      const request = store.get(key);
      let value: T;
      let failure: unknown;
      request.onsuccess = () => {
        try {
          const parsed = request.result === undefined ? null : recordSchema.parse(request.result);
          const current = parsed ? { ...parsed, state: 'unconfirmed' as const } : null;
          if (current && (current.actorId !== actorId || current.type !== type)) throw new Error('Invalid stored record');
          if (current && legacy && current.id !== legacy.id) {
            throw new PendingOperationConflict('Conflicting saved operations require reconciliation.');
          }
          const record = current ?? legacy;
          const result = change(record);
          value = result.value;
          if (result.next === null) store.delete(key);
          else if (result.next !== undefined) store.put(result.next, key);
          else if (!current && legacy) store.put(legacy, key);
          else if (current && !parsed?.state) store.put(current, key);
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => {
        // Remove the old tab record only after the durable write commits.
        if (oldValue !== null) {
          try { sessionStorage.removeItem(legacyKey(actorId, type)); } catch { /* Safe to migrate again. */ }
        }
        resolve(value);
      };
      transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Storage transaction aborted'));
      transaction.onerror = () => { /* onabort reports the transaction failure. */ };
    });
  } catch (error) {
    if (error instanceof PendingOperationConflict) throw error;
    throw new PendingStorageError('Cannot access saved operations. No new request was sent.');
  }
};

export const readPendingOperation = (actorId: string, type: OperationType) =>
  transact(actorId, type, record => ({ value: record }));

export const reservePendingOperation = (actorId: string, type: OperationType, payload: unknown, expectedId?: string) => {
  const serialized = JSON.stringify(payload);
  if (serialized === undefined) throw new PendingStorageError('Operation details cannot be stored.');
  return transact(actorId, type, existing => {
    if (expectedId && existing?.id !== expectedId) {
      throw new PendingOperationConflict('This saved operation has already been resolved or replaced.');
    }
    if (existing) {
      if (JSON.stringify(existing.payload) !== serialized) {
        throw new PendingOperationConflict('The previous operation is unconfirmed. Retry it with the original details first.');
      }
      return { value: existing };
    }
    const record: PendingOperation = {
      version: 1, actorId, type, id: crypto.randomUUID(), payload: JSON.parse(serialized) as unknown, state: 'unconfirmed',
    };
    return { value: record, next: record };
  });
};

export const removePendingOperation = (record: PendingOperation) =>
  transact(record.actorId, record.type, current => ({
    value: undefined, ...(current?.id === record.id ? { next: null } : {}),
  }));
