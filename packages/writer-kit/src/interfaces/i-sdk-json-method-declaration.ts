import type { ISdkJsonDeclaration } from './i-sdk-json-declaration.js';
import type { ISdkJsonMethodSignature } from './i-sdk-json-method-signature.js';
import type { ISdkJsonTypeMember } from './i-sdk-json-type-member.js';
import type { ISdkJsonTypeNode } from './i-sdk-json-type-node.js';

/**
 * A method's declaration in one language (`decls[<language>][<method path>]`, F45, D221).
 *
 * @remarks
 * docs-ui reads a TypeScript signature in `signature`, and a Python or Go one beside the name
 * (docs-platform `packages/docs-ui/src/languages/typescript.tsx:253-306`, `python.tsx:125-176`,
 * `go.tsx:125-183@5ae2b1f`).
 */
export interface ISdkJsonMethodDeclaration extends ISdkJsonDeclaration {
  /** Its name in the language, the end of `qualified`. */
  ident: string;
  /** The call as the language writes it, such as `client.accounts.create`. */
  qualified: string;
  /** The signature as the SDK's source declares it, on one line. */
  text: string;
  /** A TypeScript method's signature. */
  signature?: ISdkJsonMethodSignature;
  /** A Python or Go method's arguments. */
  parameters?: readonly ISdkJsonTypeMember[];
  /** What a Python method returns. */
  returns?: ISdkJsonTypeNode;
  /** What a Go method returns, each result. */
  returnType?: readonly ISdkJsonTypeNode[];
  /** The paths of its arguments' declarations, the request options left out. */
  paramsChildren: readonly string[];
  /** The paths of what it responds with; two for a method that also streams. */
  responseChildren: readonly string[];
}
