/**
 * One file an import plan writes, as the working-tree guard compares it with the file on disk.
 */
export interface IPlannedFileWrite {
  /** The file, absolute. */
  path: string;
  /** Its planned text, or `null` for a move destination that takes the source's bytes. */
  text: string | null;
}
