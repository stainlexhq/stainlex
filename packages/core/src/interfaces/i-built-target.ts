import type { IWrittenTarget } from './i-written-target.js';

/** How the build of one target ended. */
export interface IBuiltTarget {
  /** The target name, for example `typescript`. */
  readonly target: string;
  /** What was written; `null` when nothing was. */
  readonly writtenTarget: IWrittenTarget | null;
  /** Whether it has an unwritable shape or a failed check. */
  readonly isFailed: boolean;
}
