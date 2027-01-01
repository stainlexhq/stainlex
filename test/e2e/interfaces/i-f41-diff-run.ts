import type { IF38DiffRun } from './i-f38-diff-run.js';

/** One `stainlex diff --breaking` run of the F41 suite of Python and Go, with the bytes it printed. */
export interface IF41DiffRun extends IF38DiffRun {
  /** What it printed, which a second run must repeat. */
  readonly stdout: string;
}
