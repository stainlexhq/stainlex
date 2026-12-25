import type { ISdkJsonLocatedMethod } from './i-sdk-json-located-method.js';
import type { ISdkJsonLocatedModel } from './i-sdk-json-located-model.js';

/**
 * The methods and models met while the resource tree is built, appended in the order they are met
 * (F45, P3).
 */
export interface ISdkJsonCollectedNodes {
  /** The documented methods met so far. */
  methods: ISdkJsonLocatedMethod[];
  /** The models met so far. */
  models: ISdkJsonLocatedModel[];
}
