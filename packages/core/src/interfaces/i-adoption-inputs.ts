import type { ISuppressionRule } from '@stainlex/diagnostics';
import type { IAdoptionInputCandidate } from '@stainlex/migrate';

import type { IBuildSourceRequest } from './i-build-source-request.js';

/**
 * What `adopt` measured of its candidate spec and config, for the input-pinning ladder.
 */
export interface IAdoptionInputs {
  /** The candidate's hashes, endpoint count and transformed-spec comparison; `null` when there is none. */
  candidate: IAdoptionInputCandidate | null;
  /**
   * The candidate config's reasoned `diagnostics.ignored` rules for `Adoption/InputsUnpinned`, the
   * only suppression adopt applies; a rule without a `reason` is left out.
   */
  suppressionRules: readonly ISuppressionRule[];
  /** Where the candidate was read from, which T1 is built at; `null` when there is no candidate source. */
  sources: IBuildSourceRequest | null;
  /** Each target's resolved `production_repo` (`resolveProductionRepo`) in the candidate config, by target name, for the targets that name a repository. */
  productionRepositories: Readonly<Record<string, string>>;
}
