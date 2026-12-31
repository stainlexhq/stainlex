import type { IImportReport, IImportResult } from '@stainlex/core';

/** One thing of the account, and what becomes of it. */
export type StatusImportJsonLine = Omit<IImportReport['lines'][number], 'doneText' | 'release'>;

/** What `stainlex status import statuspage --format json` prints (F50, design appendix §C). */
export interface IStatusImportJsonReport extends Pick<IImportResult, 'otherPages' | 'problems'> {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** Whether the page was imported; not with `--dry-run`, and not while the question is open. */
  isRecorded: boolean;
  /** What the page is called at Statuspage. */
  pageName: string;
  /** What comes over, what waits and what stays; once it is imported, only what waits and what stays. */
  lines: readonly StatusImportJsonLine[];
  /** What the import added; empty before it. */
  added: readonly StatusImportJsonLine[];
  /** What it wrote anew, since Statuspage had something else by now. */
  refreshed: readonly StatusImportJsonLine[];
  /** What must be answered with `--old-subscribers` before the import; `null` when nothing must. */
  question: IImportReport['question'];
}
