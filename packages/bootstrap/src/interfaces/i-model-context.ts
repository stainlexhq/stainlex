import type { IOpenApiResponse } from '@stainlex/openapi';

/**
 * What model selection reads of the document besides the resource tree.
 */
export interface IModelContext {
  /** The names of the component schemas, which a reference must name to count. */
  knownSchemas: ReadonlySet<string>;
  /** The name each component would give its model, which no other model may take. */
  componentModelNames: ReadonlySet<string>;
  /** The `components.responses` map, which a `$ref` response is looked up in. */
  componentResponses: Record<string, IOpenApiResponse>;
  /** Each resource's class name, by family: the dotted path of its parent resource, `''` at the top. */
  classNamesByFamily: ReadonlyMap<string, ReadonlySet<string>>;
  /**
   * Whether every enabled target can declare a model of this class name.
   *
   * @param className - the model's PascalCase name.
   * @returns `true` when each can.
   */
  isModelNameFree(className: string): boolean;
}
