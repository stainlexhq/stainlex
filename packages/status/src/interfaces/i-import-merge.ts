import type { ImportedRowKind } from '../enums/imported-row-kind.enum.js';
import type { IChangeText } from './i-change-text.js';
import type { IStatusStatement } from './i-status-statement.js';

/** What is known of a row before an import writes it (F50, design part 3 §13): the content itself or a hash of it, all three alike. */
export interface IImportStanding {
  /** What is here now; `null` when there is no such row. */
  present: string | null;
  /** What the last import wrote; `undefined` when none did. */
  written: string | undefined;
  /** What this import brings. */
  incoming: string;
  /** Whether what is here is only what everybody has who has set nothing. */
  isUnset?: boolean | undefined;
}

/** One row that an import brings, with the content that the rule compares. */
export interface IImportCandidate extends Omit<IImportStanding, 'written'> {
  /** Its id in the old page. */
  id: string;
  /**
   * What the row is to be when nobody has touched it here, where that is more than what comes: an empty text of the old page
   * clears none. A text typed here is never taken for one that came.
   */
  filled?: string;
}

/** What an import does with some rows of one kind. */
export interface IImportSorting {
  /** The ids of those to write: added, or refreshed. */
  dueIds: ReadonlySet<string>;
  /** The ids of those that somebody changed here. */
  keptIds: readonly string[];
  /** Notes what is written. It belongs in the batch that writes the rows, so that a stop never parts the two. */
  notes: readonly IStatusStatement[];
}

/** Something that an import brings and that stays as it is here, because somebody made or changed it here. */
export interface IKeptRow {
  kind: ImportedRowKind;
  /** Its id in the old page. */
  id: string;
  /** The day, `YYYY-MM-DD`, of the downtime of a component. */
  day?: string;
}

/** What one batch of an import does to the page, by the rule. */
export interface IImportPlan {
  /** What writes the rows; none when none is due. */
  statements: readonly IStatusStatement[];
  /** As in {@link IImportSorting}. */
  notes: readonly IStatusStatement[];
  /** What the change log says was written, as the plan that is written has it. */
  writtenTexts: readonly IChangeText[];
  /** As in `IContentWritePlan`. */
  replacedTexts?: readonly IChangeText[];
  kept: readonly IKeptRow[];
}
