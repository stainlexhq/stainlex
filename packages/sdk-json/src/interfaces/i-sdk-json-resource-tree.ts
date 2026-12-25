import type {
  ISdkJsonLocatedMethod,
  ISdkJsonLocatedModel,
  ISdkJsonResource,
} from '@stainlex/writer-kit';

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
