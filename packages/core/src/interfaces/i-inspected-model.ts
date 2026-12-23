import type { DomainException, IDiagnostic, ISuppressionRule } from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';

import type { IBuildLoaded } from './i-build-loaded.js';

/**
 * What a run up to the SDK model loaded and built, for a command that measures the inputs without
 * writing anything (F46 `adopt`, the input-pinning ladder).
 */
export interface IInspectedModel {
  /** What was loaded before the run ended, or `null` when it stopped before the config was read. */
  loaded: IBuildLoaded | null;
  /** The SDK model, or `null` when the run stopped before it. */
  model: ISdkModel | null;
  /** The config's `diagnostics.ignored` rules, empty when the config did not validate. */
  suppressionRules: readonly ISuppressionRule[];
  /** The run's findings, in output order, as `lint` reports them; they say why a stopped run stopped. */
  diagnostics: readonly IDiagnostic[];
  /** The deliberate failure that ended the run, such as a missing config, as `lint` reports it; else `null`. */
  error: DomainException | null;
  /** The config's targets without `skip: true` (`BuildSourceService.listEnabledTargets`); none when it did not validate. */
  enabledTargets: readonly string[];
}
