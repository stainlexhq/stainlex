import type { IReadmeExampleModel } from '@stainlex/sdk-model';

import type { IReadmeExampleFallback } from './i-readme-example-fallback.js';

/**
 * A target's README examples once `--skip-unsupported` has left methods out (`SkippedReadmeExampleService`).
 */
export interface IReadmeExampleResolution {
  /** The examples the target's README writes: none calls a method the target leaves out. */
  readmeExamples: readonly IReadmeExampleModel[];
  /** Each skipped example method with the method that replaced it. */
  fallbacks: readonly IReadmeExampleFallback[];
}
