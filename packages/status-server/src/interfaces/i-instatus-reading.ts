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

/** The components and groups that the public page shows, by their ids: the status of each, in Instatus's words. */
export type PublicComponents = ReadonlyMap<string, string>;

/** What the second copy of the public list of components changes. */
export interface ILatestComponents {
  /** The rows to write. */
  items: readonly IImportItem[];
  /** The rows that go. */
  removed: ReadonlyArray<Pick<IImportItem, 'externalId' | 'kind'>>;
}

/** What the public page shows, by its ids. */
export interface IInstatusPublicThings {
  components: PublicComponents;
  /** The updates that are postmortems. */
  postmortemIds: ReadonlySet<string>;
  maintenanceIds: ReadonlySet<string>;
}

/** What became of the rows of one answer. */
export interface IInstatusTaking {
  items: readonly IImportItem[];
  /** The ids of those that the public page does not show. They are not staged. */
  hiddenIds: readonly string[];
  /** What those are called that have a state nobody here knows. */
  unknownNames: readonly string[];
}
