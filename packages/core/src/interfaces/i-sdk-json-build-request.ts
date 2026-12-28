import type { DiagnosticCollector } from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';

import type { IWriterArtefacts } from './i-writer-artefacts.js';

/**
 * What one build gives `SdkJsonBuildService` (F31, F45, M8 task 720).
 */
export interface ISdkJsonBuildRequest {
  /** Receives the code samples each target's language has none of (R-N). */
  collector: DiagnosticCollector;
  /** The SDK model, which SDKJSON describes. */
  model: ISdkModel;
  /** The targets this run writes, whose writers say whether SDKJSON is needed. */
  selectedTargets: readonly IWriterArtefacts[];
  /**
   * Every target the config enables, whether or not this run selects it, in registry order: SDKJSON
   * carries all their snippets and READMEs, so `build --target <one>` gives the same document.
   */
  configuredTargets: readonly IWriterArtefacts[];
  /**
   * Gives the model a target writes (its `--skip-unsupported` copy, else `model`), so a README in
   * SDKJSON is the README the target writes.
   *
   * @param target - the target.
   */
  resolveTargetModel(target: string): ISdkModel;
}
