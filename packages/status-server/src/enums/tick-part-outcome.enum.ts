/** How one run of a part of the tick ended (F50, design part 1 §1). */
export enum TickPartOutcome {
  /** It did its work, or found none to do. */
  done = 'done',
  /** Another run of it is under way, here or on another server, so nothing was done. */
  heldElsewhere = 'heldElsewhere',
  /** It failed; the log has it, and the team was told. */
  failed = 'failed',
}
