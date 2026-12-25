import type { ISdkJsonTypeNode } from './i-sdk-json-type-node.js';

/**
 * A member of an object type written in place, or an argument of a method's signature (F45; docs-ui
 * `languages/typescript.tsx:206-214,263-270@5ae2b1f`).
 */
export interface ISdkJsonTypeMember {
  /** Its name. */
  ident: string;
  /** Whether it may be left out. */
  optional: boolean;
  /** Its type. */
  type: ISdkJsonTypeNode;
}
