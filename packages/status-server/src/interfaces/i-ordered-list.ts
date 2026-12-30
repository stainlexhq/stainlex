import type { IOrderedRow } from './i-ordered-row.js';

/** A list whose rows can be moved (F50, SP-13). */
export interface IOrderedList {
  /** The address the moves are sent to. */
  path: string;
  /** The heading of its panel. */
  title: string;
  /** What else is sent with a move, by name: which of the screen's lists it is. */
  fields: Readonly<Record<string, string>>;
  /** Its rows, in order. */
  rows: readonly IOrderedRow[];
}
