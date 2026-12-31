import type { IStatusStore } from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { CsvSeparator } from '../services/csv-reading.function.js';
import type { ImportConsentService } from '../services/import-consent.service.js';
import type { ImportLeaseService } from '../services/import-lease.service.js';
import type { SubscriberArrivalService } from '../services/subscriber-arrival.service.js';
import type { SubscriberCsvService } from '../services/subscriber-csv.service.js';
import type { IArrivingSubscriber, SubscriberArrivalCounts } from './i-arriving-subscriber.js';
import type { IOwnerProof } from './i-owner-proof.js';

/** A CSV file with subscribers whose first line has been read. */
export interface IOpenSubscriberList {
  text: string;
  separator: CsvSeparator;
  /** The number of the line that names the columns. */
  headerLine: number;
  /** The place of each column that is read, by its name. */
  places: ReadonlyMap<string, number>;
  /** How many columns the first line names. */
  columnCount: number;
  /** The columns that nobody reads here, as they are written. */
  ignoredColumns: readonly string[];
}

/** The components of the page, for reading their names in a cell. */
export interface IComponentNames {
  /** Each by its name. */
  idsByName: ReadonlyMap<string, string>;
  /** How many semicolons the name with the most of them has, and one: that many parts of a cell can be one name. */
  longestName: number;
}

/** What the rows of a list are read by. */
export interface ISubscriberListReading {
  components: IComponentNames;
  /** What an owner said of the whole list; `null` for nothing. */
  owner: IOwnerProof | null;
}

/** A row that stays behind, by its line alone: nobody's address is in a message. */
export interface ISubscriberListProblem {
  /** The line of the file. */
  line: number;
  /** Why, in one sentence. */
  text: string;
}

/** What a row of a list gives. */
export type SubscriberListRow =
  | { person: IArrivingSubscriber; problem: null }
  | { person: null; problem: ISubscriberListProblem };

/** The sentence of an owner about a whole list, as somebody typed it. */
export interface IOwnerWords {
  /** The owner's email address. */
  email: string;
  /** How these people agreed. */
  text: string;
  /** The day by which all of them had. */
  confirmedOn: string;
}

/** A list to import. */
export interface ISubscriberListRequest {
  /** The file. */
  bytes: Uint8Array;
  /** What an owner says of the whole list; `null` for nothing. */
  ownerWords: IOwnerWords | null;
  /** Whether it is only counted. */
  isDryRun: boolean;
}

/** What became of a list, or would (F50, SP-87). */
export interface ISubscriberListImport {
  /** Whether people were written. */
  isRecorded: boolean;
  /** How many people became what. */
  counts: SubscriberArrivalCounts;
  /** How many of the new ones have nothing left of what they chose, and hear of nothing until they choose anew. */
  choiceGoneCount: number;
  /** How many rows stay behind because something in them cannot be read. */
  problemCount: number;
  /** The first of them. */
  problems: readonly ISubscriberListProblem[];
  /** The columns that nobody reads here. */
  ignoredColumns: readonly string[];
}

/** What imports a list. */
export interface ISubscriberListImportParts {
  store: IStatusStore;
  arrivals: SubscriberArrivalService;
  lists: SubscriberCsvService;
  /** Keeps imports apart. */
  importLease: ImportLeaseService;
  /** The only source of now. */
  clock: IClock;
  /** For the id of the line in the change log. */
  random: IRandom;
}

/** What the reader of a list works with. */
export interface ISubscriberCsvParts {
  consents: ImportConsentService;
  /** The only source of now. */
  clock: IClock;
  /** For the ids of the people. */
  random: IRandom;
}
