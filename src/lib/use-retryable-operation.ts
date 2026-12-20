import { getOperationActor } from './operation-actor';
import { runPendingOperation, type OperationType } from './pending-operations';

export { OperationRejected } from './pending-operations';

export const useRetryableOperation = (type: OperationType) =>
  async <T,>(payload: unknown, execute: (id: string) => Promise<T>): Promise<T> => {
    const actorId = getOperationActor();
    if (!actorId) throw new Error('Sign in to continue this operation.');
    return runPendingOperation(actorId, type, payload, execute);
  };
