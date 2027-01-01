/** How far the newest import is, by what the database says (F50, design appendix §D, screen 11). */
export enum ImportStage {
  /** There is none, or it is forgotten. */
  none = 'none',
  /** Not everything is read. */
  reading = 'reading',
  /** Everything is read, and nothing is written. */
  read = 'read',
  /** It is being written, or was stopped at that. */
  writing = 'writing',
  /** It is done. */
  done = 'done',
}
