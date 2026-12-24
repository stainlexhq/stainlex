import type { IClientModel } from './i-client-model.js';
import type { IModelDefinition } from './i-model-definition.js';
import type { IResourceModel } from './i-resource-model.js';

/** The parts of the SDK model whose fields `applySchemaPropertyOrder` orders. */
export interface IOrderedSdkModelParts {
  /** The declared models. */
  readonly models: readonly IModelDefinition[];
  /** The client, whose own methods are ordered. */
  readonly client: IClientModel;
  /** The resources, whose methods are ordered at every depth. */
  readonly resources: readonly IResourceModel[];
}
