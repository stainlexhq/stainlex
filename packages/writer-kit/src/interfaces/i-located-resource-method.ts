import type { IMethodModel } from '@stainlex/sdk-model';

/**
 * A method with the path of resources that reaches it from the client, so a snippet can call it
 * (F36).
 */
export interface ILocatedResourceMethod {
  /** The snake_case resource names from the client down to the method's resource; empty for a `$client` method. */
  resourcePath: readonly string[];
  /** The method. */
  method: IMethodModel;
}
