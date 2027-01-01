import type { IStatusStore } from '@stainlex/status';

import type { IImportReport } from './i-import-report.js';
import type { IImportResult } from './i-import-run.js';
import type { IStatuspageImport, IStatuspageImportParts } from './i-statuspage-import.js';

/** What the command that imports from Statuspage needs of its host (F50, design appendix §C). */
export interface IStatuspageImportToolOptions extends Pick<
  IStatuspageImportParts,
  'guardedFetch' | 'httpRequester' | 'publishTarget' | 'reportFailure'
> {
  /** The store of the open status database. */
  store: IStatusStore;
}

/** What the command on the server works with. It needs no running admin, and may run beside one. */
export interface IStatuspageImportTools extends Pick<
  IStatuspageImport,
  'previews' | 'readings' | 'writer'
> {
  /** Says in one line how far the reading is; `null` before there is anything to say. */
  describeProgress: () => Promise<string | null>;
  /** Writes what an import will do as the screen has it. */
  describeReport: (report: IImportReport) => string;
  /** Writes what an import did as the screen has it. */
  describeResult: (result: IImportResult) => string;
}
