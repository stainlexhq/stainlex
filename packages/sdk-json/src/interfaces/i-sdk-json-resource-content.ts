import type { IMethodModel, IResourceModel } from '@stainlex/sdk-model';

/**
 * What one SDKJSON resource is built from: a resource's methods and sub-resources, the client's
 * methods for `$client`, or nothing for `$shared` (F45).
 */
export interface ISdkJsonResourceContent {
  /** Its methods, in model order; only the documented ones are written. */
  methods: readonly IMethodModel[];
  /** Its sub-resources, in model order; only the documented ones are written. */
  subresources: readonly IResourceModel[];
}
