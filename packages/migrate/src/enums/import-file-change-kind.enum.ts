/**
 * What an import plan does to one file (M19 design §4.1).
 *
 * @remarks
 * Applied in this order, writes first, so a run stopped part way leaves the sources in place and a
 * re-run can finish (design §4.5): writes, then moves, then removes.
 */
export enum ImportFileChangeKind {
  /** A file is written with the change's text, replacing any file at the path. */
  write = 'write',
  /** A file is moved to the change's destination (`git mv` when tracked), then rewritten when the change carries text. */
  move = 'move',
  /** A file is deleted (`git rm` when tracked). */
  remove = 'remove',
}
