import type { ISdkModel } from '@stainlex/sdk-model';
import type { ITargetInspection } from '@stainlex/writer-kit';

import type { ISkippedMember } from './i-skipped-member.js';

/**
 * How `--skip-unsupported` ended for one target (`UnsupportedSkipService`, task 1313).
 */
export interface ITargetSkipOutcome {
  /** The SDK model the target's writer writes: the skips written in, or the model itself. */
  writtenModel: ISdkModel;
  /**
   * The writer's last inspection: of the written model, with no shape, when every shape was
   * skipped; else of the pass that met a shape no skip clears, whose shapes block the target.
   */
  inspection: ITargetInspection;
  /** The methods and models left out, in the order they were found; none for a blocked target. */
  skippedMembers: readonly ISkippedMember[];
}
