import type { IModelDefinition } from './i-model-definition.js';

/** What declares the fields of an object in a README example: a declared model or an inline object. */
export interface IObjectFieldSource extends Pick<
  IModelDefinition,
  'additionalProperties' | 'composedModels' | 'properties' | 'unmergedTypes'
> {
  /** The model whose read-only fields a request does not take, or `null` when it takes them. */
  readOnlyOwner: string | null;
}
