/** Where a block mapping or list stands below the key it is the value of. */
export interface IValueOffset {
  /** How many columns it stands to the right of the key. */
  columns: number;
  /** Whether it is a list. */
  isList: boolean;
}
