/**
 * One line of a tracked file that holds a searched text (`git grep -n`).
 */
export interface IGitGrepMatch {
  /** The file, as a POSIX path from the working tree's root. */
  path: string;
  /** The line's number, from 1. */
  line: number;
  /** The line's text, without its line ending. */
  text: string;
}
