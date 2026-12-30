import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IMonitorRunRequest } from './i-monitor-run-request.js';
import type { IRedactionSet } from './i-redaction-set.js';

/**
 * What a run knows before its checks start and its report repeats (F48, design §5).
 */
export interface IRunFacts {
  /** The run's sortable id. */
  runId: string;
  /** When the run started, from `IClock`. */
  startedAt: Date;
  /** The run's request: its label, its location and the fires the daemon skipped. */
  request: IMonitorRunRequest;
  /** Every resolved secret of the selected checks. */
  redactionSet: IRedactionSet;
  /** The diagnostics of the check files and of the state read. */
  diagnostics: readonly IDiagnostic[];
}
