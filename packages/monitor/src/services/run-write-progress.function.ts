import type { IRunHistoryProgress } from '../interfaces/i-run-history-progress.js';
import type { IRunWriteProgress } from '../interfaces/i-run-write-progress.js';

/**
 * The history progress of a run that has written nothing yet (F50, appendix 2 §G).
 *
 * @returns a new one, which the run's writes change.
 */
export function createRunHistoryProgress(): IRunHistoryProgress {
  return {
    isRecordOwn: false,
    isDetailStoredByName: new Map(),
    summaryBefore: null,
    summary: { revision: null, lastText: null },
    day: { checksByWrite: [], stored: null },
    feedBefore: null,
  };
}

/**
 * The progress of a run that has written nothing yet (F50, appendix 2 §G).
 *
 * @param stateRevision - the store's revision of the state the run read.
 * @returns a new one, which the run's writes change.
 */
export function createRunWriteProgress(stateRevision: string | null): IRunWriteProgress {
  return {
    state: { revision: stateRevision, lastText: null },
    history: createRunHistoryProgress(),
    lastWriteEndedAt: null,
  };
}
