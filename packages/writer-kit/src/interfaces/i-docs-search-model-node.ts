import type { IMethodModel, IResourceModel } from '@stainlex/sdk-model';

/**
 * The SDK model's side of one SDKJSON resource while docs search walks it: a resource's methods and
 * sub-resources, the client's methods for `$client`, nothing for `$shared` (F31).
 */
export interface IDocsSearchModelNode {
  /** Its methods, which say whether each is exposed to MCP. */
  methods: readonly IMethodModel[];
  /** Its sub-resources. */
  subresources: readonly IResourceModel[];
}
