import type {
  IImportReport,
  IImportResult,
  ImportSource,
  OldSubscriberChoice,
} from '@stainlex/status-server';

/** What `status import` is asked to do (F50, design appendix §C). */
export interface IStatusImportRequest {
  /** The service that has the page. */
  source: `${ImportSource}`;
  /** The absolute path of the database, which must be there. */
  databasePath: string;
  /** The public store, which keeps the images: `publishTo` of `status.yml`. */
  storeAddress: string;
  /** The absolute folder that a store such as `./page` is in. */
  directory: string;
  /** The id of the page there; `null` to find it out. */
  pageId: string | null;
  /** What becomes of the people who may never have been asked; `null` when nobody said so. */
  oldSubscribers: `${OldSubscriberChoice}` | null;
  /** Whether only to say what the import would do. */
  isDryRun: boolean;
  /** Told in one line how far the reading is, now and then. */
  onProgress: (line: string) => void;
}

/** How `status import` ended. */
export interface IStatusImportOutcome {
  /** What the import will do, as it was before it began; `null` when it was stopped before everything was read. */
  report: IImportReport | null;
  /** What it did; `null` with `--dry-run`, after a stop, and while the one question has no answer. */
  result: IImportResult | null;
  /** The same as the screen of the admin says it; empty after a stop. */
  text: string;
}
