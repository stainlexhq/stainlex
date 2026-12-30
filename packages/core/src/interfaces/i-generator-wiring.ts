import type { ISdkModelModule } from '@stainlex/sdk-model';
import type { YamlSourceService } from '@stainlex/source-positions';

import type { ISharedParts } from './i-shared-parts.js';

/** What the composition root hands the generator half when it loads it. */
export interface IGeneratorWiring {
  /** The parts both halves use; one child-process service, so `stop` and `kill` reach every process. */
  sharedParts: ISharedParts;
  /** Builds the SDK model; `init` and `migrate` read more of it than the builder. */
  sdkModelModule: ISdkModelModule;
  /** Parses every config, scenario and release file with source positions. */
  yamlSourceService: YamlSourceService;
}
