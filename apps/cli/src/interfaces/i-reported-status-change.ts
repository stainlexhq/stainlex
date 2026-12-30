import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IStatusChangeResult } from './i-status-change-result.js';
import type { IStatusStoreChoice } from './i-status-store-choice.js';

/** A change of the status page with what came of it, ready to be printed (F50, design part 1 §5.4). */
export interface IReportedStatusChange {
  /** What was understood of the times that were typed. */
  readBack: readonly string[];
  /** What came of it. */
  result: IStatusChangeResult;
  /** The store. */
  store: IReportedStatusStore;
}

/** The store of a command, as far as a report names it. */
export interface IReportedStatusStore extends Pick<
  IStatusStoreChoice,
  'storeAddress' | 'storeArguments'
> {
  /** What a person should know of it. */
  diagnostics: readonly IDiagnostic[];
  /** The line that publishes what is on record already. */
  publishLine: string;
}
