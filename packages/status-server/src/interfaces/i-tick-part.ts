import type { LeaseName } from '@stainlex/status';

import type { ServerPart } from './i-server-part.js';

/** One job of the tick (F50, design part 1 §1): a named part with a lease. */
export interface ITickPart {
  /** The lease that keeps the job from running twice at once. */
  readonly leaseName: LeaseName;
  /** What the log and the team call it. */
  readonly configPart: ServerPart;
  /**
   * Does the job once.
   *
   * @returns once it is done, or there was nothing to do; rejects when it failed. The lease saves work and proves
   *   nothing, so the job must also be right when it runs twice.
   */
  run(): Promise<void>;
  /**
   * Keeps for the admin's screens that a run failed.
   *
   * @param reason - why, as one line with no address in it.
   */
  noteFailure(reason: string): Promise<void>;
}
