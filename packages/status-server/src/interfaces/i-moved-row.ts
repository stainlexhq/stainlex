/** The row that was moved last, so that the keyboard goes on where it was. */
export interface IMovedRow {
  /** The id of the component or the group. */
  id: string;
  /** Which button moved it. */
  direction: string;
}
