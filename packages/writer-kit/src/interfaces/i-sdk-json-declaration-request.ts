import type { ISdkModel } from '@stainlex/sdk-model';

import type { ISdkJsonLocatedMethod } from './i-sdk-json-located-method.js';
import type { ISdkJsonLocatedModel } from './i-sdk-json-located-model.js';

/**
 * What a target writes its SDKJSON declarations for (F45, M20 task 1570).
 */
export interface ISdkJsonDeclarationRequest {
  /** The model the target writes: its `--skip-unsupported` copy, else the SDK model. */
  model: ISdkModel;
  /** Every documented method, in tree order. One the target does not write has no declaration. */
  methods: readonly ISdkJsonLocatedMethod[];
  /** Every declared model, in tree order. One the target does not write has no declaration. */
  models: readonly ISdkJsonLocatedModel[];
}
