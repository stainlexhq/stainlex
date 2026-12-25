import type { ISdkJsonTypeMember } from './i-sdk-json-type-member.js';
import type { ISdkJsonTypeNode } from './i-sdk-json-type-node.js';

/**
 * A TypeScript method's signature in SDKJSON (F45; docs-ui `languages/typescript.tsx:259-303@5ae2b1f`).
 */
export interface ISdkJsonMethodSignature {
  /** Its arguments, the request options among them. */
  parameters: readonly ISdkJsonTypeMember[];
  /** What it returns. */
  returns: ISdkJsonTypeNode;
}
