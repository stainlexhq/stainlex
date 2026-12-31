/** How far a row of the import's staging table is (F50, design part 3 §13): its `state`. */
export enum ImportItemState {
  /** Something about it must still be asked of Statuspage. */
  waiting = 'waiting',
  /** Nothing is left to ask. */
  read = 'read',
}
