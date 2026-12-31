import type { InstatusRow } from '../services/instatus-row.service.js';
import type { IImportItem } from './i-import-item.js';

/** One thing of a row that Instatus gave: a group has its components in it, each a thing by itself. */
export interface IInstatusThing {
  /** What it is made of. It says what the thing is called. */
  row: InstatusRow;
  /**
   * Makes its row for the staging table; `null` when the public page does not show it.
   *
   * @throws {InstatusWordUnknownException} when it has a state that nobody here knows.
   * @throws {SourceUnreadableException} when it is not as it should be.
   */
  toItem: () => IImportItem | null;
}

/** What the public page shows, by its ids. */
export interface IInstatusPublicThings {
  /** Components and groups. */
  componentIds: ReadonlySet<string>;
  /** The updates that are postmortems. */
  postmortemIds: ReadonlySet<string>;
}

/** What became of the rows of one answer. */
export interface IInstatusTaking {
  items: readonly IImportItem[];
  /** How many the public page does not show. */
  hiddenCount: number;
  /** What those are called that have a state nobody here knows. */
  unknownNames: readonly string[];
}
