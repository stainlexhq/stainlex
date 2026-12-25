import type { IMethodModel, IResourceModel } from '@stainlex/sdk-model';

/** One resource the CLI may write a command group for, with the methods that become commands. */
export interface ICliResourceNode {
  /** The resource. */
  resource: IResourceModel;
  /** The snake_case config names that reach it, from the top-level resource down. */
  resourcePath: readonly string[];
  /** Its methods that become commands, in declaration order; empty when it has none. */
  commandMethods: readonly IMethodModel[];
}
