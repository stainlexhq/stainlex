import type { LeaseName } from '@stainlex/status';

import type { ServerPart } from './i-server-part.js';

/** One job of the tick (F50, design part 1 §1): a named part with a lease. */
export interface ITickPart {
  /** The lease that keeps the job from running twice at once. */
  readonly leaseName: LeaseName;
  /** What the log and the team call it. */
  readonly configPart: ServerPart;
  /**
   * The lease of the part whose run comes first in a tick, because this one goes by what it finds; left out for none.
   */
  readonly runsAfter?: LeaseName;
  /**
   * Does the job once.
   *
   * @param noteProgress - to be called with each step by a job that can take minutes. One that says nothing for two minutes hangs.
   * @returns once it is done, or there was nothing to do; rejects when it failed. The lease saves work and proves
   *   nothing, so the job must also be right when it runs twice.
   */
  run(noteProgress: () => void): Promise<void>;
  /**
   * Keeps for the admin's screens that a run failed.
   *
   * @param reason - why, as one line with no address in it.
   */
  noteFailure(reason: string): Promise<void>;
  /**
   * Tells the team what the last run found. It is called after a run that did not fail, once the lease is free, and may take minutes; it
   * never rejects. Left out by a part that finds nothing to tell.
   */
  tellFindings?(): Promise<void>;
}
