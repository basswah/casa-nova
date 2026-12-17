import { useRef } from 'react';
export class OperationRejected extends Error {}

// Keep the same ID after transport failures so a retry cannot duplicate a write.
export const useRetryableOperation = () => {
  const pending = useRef<{ id: string; payload: string } | null>(null);
  return async <T>(payload: unknown, execute: (id: string) => Promise<T>): Promise<T> => {
    const serialized = JSON.stringify(payload);
    if (pending.current && pending.current.payload !== serialized) {
      throw new Error('The previous operation is unconfirmed. Retry it with the original details first.');
    }
    const operation = pending.current ?? { id: crypto.randomUUID(), payload: serialized };
    pending.current = operation;
    try {
      const result = await execute(operation.id);
      pending.current = null;
      return result;
    } catch (error) {
      if (error instanceof OperationRejected) pending.current = null;
      throw error;
    }
  };
};
