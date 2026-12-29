/** One line of a list that can be put in order: a component, or a group. */
export interface IOrderedRow {
  /** Its id. */
  id: string;
  /** Its name. */
  name: string;
  /** What to say under the name; empty for nothing. */
  note: string;
}
