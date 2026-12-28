import type { IPreparedOutput } from '@stainlex/writer-kit';

import type { ITargetCheckRequest } from './i-target-check-request.js';

/** One target's files, staged by the output writer, with the request that checks them. */
export interface IPreparedTarget {
  /** The staged files; not committed yet. */
  prepared: IPreparedOutput;
  /**
   * What the target's checks run on: the staging directory, or, for a writer with owned paths, the
   * output path itself, which holds the user's site around the owned files (M20 D222).
   */
  checkRequest: ITargetCheckRequest;
}
