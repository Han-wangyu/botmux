import type { Session } from '../types.js';
import { isHttpVirtualSession } from '../core/types.js';
import * as asyncTriggerStore from './async-trigger-store.js';
import { EXECUTION_CAPACITY_WAIT_EXPIRED } from './async-trigger-state.js';
import { readExecutionCapacityState } from './session-store.js';

type PersistedTrigger = ReturnType<typeof asyncTriggerStore.lookup>;

/** Mirror only a committed expiry of the exact, unsubmitted HTTP turn. A
 * failed write leaves the ledger intact so the next read can retry it. */
export function mirrorExpiredExecutionCapacityInput(
  owner: string,
  session: Session | undefined,
  persisted: PersistedTrigger,
): PersistedTrigger {
  if (!persisted || persisted.ownerLarkAppId !== owner || persisted.result.status !== 'pending'
    || !session || session.larkAppId !== owner || !session.executionCapacity?.hasExpiredInputs
    || !isHttpVirtualSession(session.chatId)) return persisted;

  const record = readExecutionCapacityState(owner)?.records[session.sessionId];
  if (!record || record.subject?.kind === 'v3_attempt') return persisted;
  const expiry = record.history.find(input => input.turnId === persisted.triggerId && input.state === 'terminal'
    && input.outcome === 'rejected' && (input.kind === 'fork' || input.kind === 'input')
    && Number.isFinite(input.capacityWaitExpiredAt))?.capacityWaitExpiredAt;
  if (expiry === undefined) return persisted;

  asyncTriggerStore.recordTerminalFailureStrict(session.sessionId, persisted.triggerId, expiry, owner,
    EXECUTION_CAPACITY_WAIT_EXPIRED, { ifPending: true });
  return asyncTriggerStore.lookupStrict(session.sessionId, persisted.triggerId) ?? persisted;
}
