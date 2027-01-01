import type { IParityResult } from '@stainlex/migrate';

import type { IBuildRefusal } from './i-build-refusal.js';
import type { IPairingProbeOutcome } from './i-pairing-probe-outcome.js';

/**
 * How one fixture's M7 parity run ended (tasks 633 and 634): refused at the build, or compared by
 * the parity runner.
 */
export interface IParityRunOutcome {
  /** Why no new SDK was written; `null` when the build wrote one. */
  refusal: IBuildRefusal | null;
  /** The parity runner's result; `null` when the build refused. */
  result: IParityResult | null;
  /** The codes the parity runner raised, in order; empty when it did not run. */
  parityCodes: string[];
  /** The tier C pairing probe's outcome; `null` for a row that is not tier C or when the build refused. */
  pairingProbe: IPairingProbeOutcome | null;
  /**
   * What the baseline's skipped mock tests send once they are switched on in the scratch copies
   * (F46, T3): a recording of its own, which no recorded verdict counts. Absent for a fixture not in
   * `skippedTestFixtures`, and when the build refused.
   */
  skippedTestsResult?: IParityResult;
}
