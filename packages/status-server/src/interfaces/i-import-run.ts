import type { IStatusReader, IStatusStore, LogLine } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { ImportSource } from '../enums/import-source.enum.js';
import type { ImportStage } from '../enums/import-stage.enum.js';
import type { ImportStep } from '../enums/import-step.enum.js';
import type { PeopleGap } from '../enums/people-gap.enum.js';
import type { ImportChangeService } from '../services/import-change.service.js';
import type { ImportChoiceService } from '../services/import-choice.service.js';
import type { ImportLeftoverService } from '../services/import-leftover.service.js';
import type { ImportPreviewService } from '../services/import-preview.service.js';
import type { ImportStagingService } from '../services/import-staging.service.js';
import type { IImportReport, IImportReportLine } from './i-import-report.js';
import type { IImportSourceNote } from './i-import-source-note.js';
import type { IImportProblem } from './i-import-writing.js';
import type { ISourceApiClientParts } from './i-source-api-client-parts.js';
import type { IStatusImport } from './i-status-import.js';

/** A page of an account. */
export interface IAccountPage {
  /** Its id at its service. */
  id: string;
  name: string;
  /** Where its readers find it; `null` when the account has no address that is one. */
  url: string | null;
  /** Whether only some people may read it. */
  isPrivate: boolean;
}

/** Which page of an account is to be read, and how. */
export interface IAccountReadingRequest extends Pick<ISourceApiClientParts, 'apiKey' | 'signal'> {
  /** The service that the key belongs to. */
  source: ImportSource;
  /** The id of the page; `null` to find it out. */
  pageId: string | null;
  /** Asks a person which of several pages it is. @returns the page; `null` when nobody said so. */
  choosePage: (pages: readonly IAccountPage[]) => Promise<IAccountPage | null>;
  /** How old a finished reading may be to be used again; 0 to read everything afresh. */
  finishedKeptMs: number;
}

/** What a stopped import of another page has left here, as it was when a later import ended it. */
export interface IImportLeftover {
  /** The id of the page at its service. */
  sourcePageId: string;
  /** What the page is called there. */
  pageName: string;
  source: ImportSource;
  /** How many of its incidents and maintenances did not come over. */
  missingCount: number;
  /** What it had brought, each as `<kind>/<id>`. Some of it may be gone since. */
  rows: readonly string[];
}

/** What is noted while an import is written: enough to go on after a stop. */
export interface IImportWritingNote {
  /** What the preview said before the first row was written. Afterwards it would count what is here already. */
  report: IImportReport;
  /** The step that is under way. */
  step: ImportStep;
  /** When its first row was written, in milliseconds since 1970. It stays over every stop. */
  beganAtMs: number;
  /** Its last sign. */
  signAtMs: number;
  /** The last sign before its first stop; `null` while it was never stopped. */
  stoppedAtMs: number | null;
  /** The rows that an earlier import had written, each as `<kind>/<id>`. */
  knownRows: readonly string[];
  /**
   * What stopped imports had left here when it ended them, with what those had noted of earlier ones: one for each page. Left out when
   * there is nothing.
   */
  leftBehind?: readonly IImportLeftover[];
}

/** What an import did. */
export interface IImportResult extends IImportSourceNote {
  /** What the page is called at its service. */
  pageName: string;
  /** Whether no import came before it. */
  isFirst: boolean;
  /** What it added: names where there are few, else a number. */
  added: readonly IImportReportLine[];
  /** What it wrote anew because the service had something else by now, in the same way. */
  refreshed: readonly IImportReportLine[];
  /** What waits for a later release, and what stayed. */
  lines: readonly IImportReportLine[];
  /** What somebody has to look at. */
  problems: readonly IImportProblem[];
  /** The other pages of the account that everybody may read. */
  otherPages: readonly IAccountPage[];
}

/** How far the newest import is. */
export interface IImportStanding {
  stage: ImportStage;
  /** The import; empty without one. */
  importId: string;
  /** The service it is from; Statuspage without one. */
  source: ImportSource;
  /** When its reading began, or when it was done, in milliseconds since 1970. */
  atMs: number;
  /** Whether an import is at work now, here or in another process. */
  isAtWork: boolean;
  /** While it is written; else `null`. */
  note: IImportWritingNote | null;
  /** Once it is done; else `null`. */
  result: IImportResult | null;
}

/** How far one list has been read. */
export interface IImportListReading {
  isRead: boolean;
  /** How many rows of it are here. */
  count: number;
}

/** How far a reading is. */
export interface IImportProgress {
  /** The lists that were begun, by the kind of their rows. */
  lists: ReadonlyMap<string, IImportListReading>;
  /** Why the people of the account will not be read; `null` while nothing speaks against it. */
  peopleGap: PeopleGap | null;
  /** How many questions about uptime were asked. */
  askedCount: number;
  /** How many are still to ask, as far as is known. */
  waitingCount: number;
}

/** How far one part of the work is. */
export type ImportPartState = 'done' | 'now' | 'later';

/** One part of the work, for people. */
export interface IImportPart {
  name: string;
  state: ImportPartState;
  /** How many there are by now; empty where that says nothing. */
  text: string;
}

/** What the service works with that writes an import. */
export interface IImportWriteParts {
  store: Pick<IStatusStore, 'leases'>;
  /** The only source of now. */
  clock: IClock;
  /** Finds out what an import has changed. */
  changes: ImportChangeService;
  /** Finds out what stopped imports of other pages have left. */
  leftovers: ImportLeftoverService;
  staging: ImportStagingService;
  choices: ImportChoiceService;
  previews: ImportPreviewService;
  /** What writes each kind of thing. */
  writers: Pick<
    IStatusImport,
    'components' | 'downtimes' | 'incidents' | 'pages' | 'subscribers' | 'templates' | 'uptimes'
  >;
}

/** Does work that goes on after the answer to a request; the host waits for it before it stops. */
export type RunInBackground = (work: () => Promise<void>) => void;

/** Says whether the session that gave the key goes on. */
export type IsStillSignedIn = () => Promise<boolean>;

/** What the service works with that runs imports for the screen. */
export interface IImportRunParts {
  importer: Pick<IStatusImport, 'readings' | 'standings' | 'writer'>;
  reader: IStatusReader;
  runInBackground: RunInBackground;
  /** Ends whatever is under way when the server stops. */
  stopSignal: AbortSignal;
  clock: IClock;
  /** Told, in one line, of a failure that nobody foresaw. */
  reportFailure: (line: LogLine) => void;
}

/** What the screen has to know of the work in this process. */
export interface IImportRunState {
  /** Whether something is under way here. */
  isBusy: boolean;
  /** Whether that is a reading; else it writes. */
  isReading: boolean;
  /** The service of the last reading in this process; `null` before the first one. */
  source: ImportSource | null;
  /** The pages to choose from; `null` when there is nothing to choose. */
  pages: readonly IAccountPage[] | null;
  /** Why the last work ended, in sentences for people; `null` when it did not fail. */
  failure: string | null;
}
