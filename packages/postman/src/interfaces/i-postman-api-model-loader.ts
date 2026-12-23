import type { IMonitorBuildSource } from '@stainlex/monitor';

import type { IPostmanApiModelLoad } from './i-postman-api-model-load.js';

/**
 * Loads the SDK model and the transformed spec `postman generate` reads (F49, design §2.4).
 *
 * @remarks
 * Core binds it to a wrapper of `BuildService.inspectModel`, the monitor's loader with the build's findings kept, so a
 * run that stops before the model fails as `lint` does, with its diagnostics.
 */
export interface IPostmanApiModelLoader {
  /**
   * Builds the SDK model up to its last stage, writing nothing.
   *
   * @param source - where to start, and the `--config` and `--spec` overrides.
   * @returns the model and the spec, or `null` with the findings that stopped the run; and the enabled targets.
   * @throws DomainException the run's deliberate failure, such as a missing config, as `lint` reports it.
   */
  load(source: IMonitorBuildSource): Promise<IPostmanApiModelLoad>;
}
