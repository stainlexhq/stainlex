import type { ISdkJsonDeclaration } from './i-sdk-json-declaration.js';

/**
 * A method's declaration in HTTP terms (`decls.http[<method path>]`, F45, R59, M20 task 1572): it has no call and no
 * signature, only what is sent and what comes back.
 */
export interface ISdkJsonHttpMethodDeclaration extends ISdkJsonDeclaration {
  /** The method's name in the config. */
  ident: string;
  /** The paths of its parameters' declarations, one per place they are sent in, `body` last. */
  paramsChildren: readonly string[];
  /** The paths of what the server responds with; two for a method that also streams. */
  responseChildren: readonly string[];
}
