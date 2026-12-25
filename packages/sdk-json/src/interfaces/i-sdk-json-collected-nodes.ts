import type { ISdkJsonLocatedMethod, ISdkJsonLocatedModel } from '@stainlex/writer-kit';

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
