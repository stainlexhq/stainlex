import type { DiagnosticCollector, ISuppressionRule } from '@stainlex/diagnostics';
import type {
  IAdoptionInputCandidate,
  IAdoptionLayout,
  IAdoptionRun,
  IAdoptionWorkspace,
} from '@stainlex/migrate';
import type { ISdkModel } from '@stainlex/sdk-model';

import type { IAdoptRequest } from './i-adopt-request.js';
import type { IBuildSourceRequest } from './i-build-source-request.js';

/**
 * What steps 0 to 3 of `stainlex adopt` hand steps 4 to 9: the scratch clone, the layout, T1 and
 * what it was built from.
 */
export interface IAdoptionStepsContext {
  /** The flags. */
  request: IAdoptRequest;
  /** The scratch clone. */
  workspace: IAdoptionWorkspace;
  /** The layout step 0 read; steps 0 to 3 stop before here when it is `null`. */
  layout: IAdoptionLayout;
  /** The results of steps 0 to 3. */
  run: IAdoptionRun;
  /** Every finding of the run so far, in the order raised. */
  collector: DiagnosticCollector;
  /** What rung 1 measured, which G1's trailers record; `null` when no candidate loaded. */
  candidate: IAdoptionInputCandidate | null;
  /** Where the candidate was read from, whose first spec the parity checks' mock serves. */
  sources: IBuildSourceRequest | null;
  /** The SDK model T1 was written from; `null` when no T1 was built. */
  model: ISdkModel | null;
  /** The candidate config's reasoned `Adoption/InputsUnpinned` rules. */
  suppressionRules: readonly ISuppressionRule[];
  /** Each target's resolved `production_repo` (`resolveProductionRepo`), by target name. */
  productionRepositories: Readonly<Record<string, string>>;
}
