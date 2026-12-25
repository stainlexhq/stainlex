import type { ISdkJsonResource } from '@stainlex/writer-kit';

import type { ISdkJsonLocatedMethod } from './i-sdk-json-located-method.js';
import type { ISdkJsonLocatedModel } from './i-sdk-json-located-model.js';

/**
 * SDKJSON's resources, and the methods and models they hold in the same order, flat, for the
 * snippet and declaration maps keyed by their paths (F45).
 */
export interface ISdkJsonResourceTree {
  /** `ISdkJson.resources`. */
  resources: Readonly<Record<string, ISdkJsonResource>>;
  /** Every documented method, in the order the resources hold them. */
  methods: readonly ISdkJsonLocatedMethod[];
  /** Every model, in the order the resources hold them. */
  models: readonly ISdkJsonLocatedModel[];
}
