import type { ImportSource } from '../enums/import-source.enum.js';
import type { SourceApiClient } from '../services/source-api-client.service.js';

/** What is to be read. */
export interface IImportRequest {
  /** The service that has the page. */
  source: ImportSource;
  /** The id of the page there. */
  pageId: string;
  /** The key of its API. It is held in memory for as long as the reading takes, and nowhere else. */
  apiKey: string;
  /** Stops the reading; what was read stays. */
  signal: AbortSignal;
  /** How old a finished reading may be to be used again; without it any that is still kept. */
  finishedKeptMs?: number;
}

/** What came of a reading. */
export interface IImportReading {
  /** Under which its rows are in the staging table. */
  importId: string;
  /** Whether everything is read; `false` after a stop. */
  isComplete: boolean;
}

/** One reading while it runs. */
export interface IImportRun {
  importId: string;
  /** The id of the page at its service. */
  pageId: string;
  /** Asks the service, with the key of this reading. */
  client: SourceApiClient;
}
