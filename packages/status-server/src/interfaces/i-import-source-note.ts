import type { ImportSource } from '../enums/import-source.enum.js';

/** What is kept of the service an import is from: in its own row, its report and its result (F50, task 1906). */
export interface IImportSourceNote {
  /** Left out for Statuspage: release 0.6, which knew no other service, wrote it so, and this one may have to go on with its import. */
  source?: ImportSource;
}
