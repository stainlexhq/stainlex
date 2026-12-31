import type { IImportReport, IImportResult } from '@stainlex/core';

/** One thing of the account, and what becomes of it. */
export type StatusImportJsonLine = Omit<IImportReport['lines'][number], 'doneText' | 'release'>;

/** What `stainlex status import … --format json` prints (F50, design appendix §C). */
export interface IStatusImportJsonReport extends Pick<IImportResult, 'otherPages' | 'problems'> {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** Whether the page was imported; not with `--dry-run`, and not while the question is open. */
  isRecorded: boolean;
  /** The service the page is from; left out for Statuspage, whose document stays as it was. */
  source?: IImportReport['source'];
  /** What the page is called at its service. */
  pageName: string;
  /** Why the subscribers of the account were not read, in place of any number of them; left out when they were. */
  subscribers?: IImportReport['peopleGap'];
  /** What comes over, what waits and what stays; once it is imported, only what waits and what stays. */
  lines: readonly StatusImportJsonLine[];
  /** What the import added; empty before it. */
  added: readonly StatusImportJsonLine[];
  /** What it wrote anew, since the service had something else by now. */
  refreshed: readonly StatusImportJsonLine[];
  /** What must be answered with `--old-subscribers` before the import; `null` when nothing must. */
  question: IImportReport['question'];
}
