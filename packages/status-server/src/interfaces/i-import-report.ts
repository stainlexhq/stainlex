import type { ImportOutcome } from '../enums/import-outcome.enum.js';
import type { PeopleGap } from '../enums/people-gap.enum.js';
import type { ImportSubject } from '../enums/import-subject.enum.js';
import type { IImportFacts } from './i-import-facts.js';
import type { IImportSourceNote } from './i-import-source-note.js';

/** A release that something waits for, as the documents name it. */
export type LaterRelease = 'R2' | 'R3' | 'R5';

/** What the report says about one thing. */
export interface IImportReportLine {
  subject: ImportSubject;
  outcome: ImportOutcome;
  /** Its diagnostic; `null` for what comes over, and for what this account has none of. */
  code: 'Status/ImportIncomplete' | 'Status/NotYetHonoured' | null;
  /** The release it waits for; `null` when it waits for none. */
  release: LaterRelease | null;
  /** How many there are: 0 when this account has none; `null` for what cannot be counted. */
  count: number | null;
  /** What it is, in a few words, with the number. */
  title: string;
  /** What becomes of it, and why; empty when this account has none. */
  text: string;
  /** The same once the import is done; as `text` where that says it too. */
  doneText: string;
  /** The first of those it is about, by name: what somebody typed at Statuspage. */
  names: readonly string[];
  /** How many more there are than are named. */
  unnamedCount: number;
}

/** The one thing that an import may have to ask. */
export interface IImportQuestion {
  /** How many people it is about. */
  count: number;
  title: string;
  text: string;
}

/** Why an account cannot be imported. */
export interface IImportObstacle {
  title: string;
  text: string;
}

/** What an import will do, before it does anything (F50, design part 3 §13). */
export interface IImportReport extends IImportSourceNote {
  importId: string;
  /** What the page is called at Statuspage. */
  pageName: string;
  /** Every line, in the order in which they are read. */
  lines: readonly IImportReportLine[];
  /** Why the people of the account are not read; left out when they are. */
  peopleGap?: PeopleGap;
  /** What must be answered first; `null` when nothing must. */
  question: IImportQuestion | null;
  /** Why it cannot be imported; `null` when it can. */
  obstacle: IImportObstacle | null;
}

/** Some things of an account: how many, and the names of the first. */
export interface INamedThings {
  count: number;
  names: readonly string[];
}

/** How one line of the report is made. */
export interface IImportReportRule {
  subject: ImportSubject;
  /** The release it waits for; left out when it waits for none. */
  release?: LaterRelease;
  /** How many there are; left out for what cannot be counted, which every report has. */
  count?: (facts: IImportFacts) => number;
  title: (count: number, facts: IImportFacts) => string;
  text: (facts: IImportFacts, count: number) => string;
  /** What is said once the import is done; left out where `text` says it too. */
  doneText?: (facts: IImportFacts, count: number) => string;
  /** The first of them by name; left out where names help nobody. */
  names?: (facts: IImportFacts) => readonly string[];
}

/** The lines of a report in the groups in which they are shown. */
export interface IImportLineGroups {
  carried: readonly IImportReportLine[];
  waiting: readonly IImportReportLine[];
  left: readonly IImportReportLine[];
  /** What no account can bring. It says nothing about this one, so it comes last. */
  never: readonly IImportReportLine[];
}
