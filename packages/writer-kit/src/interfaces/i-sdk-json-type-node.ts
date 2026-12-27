import type { ISdkJsonLiteralValue } from './i-sdk-json-literal-value.js';
import type { ISdkJsonTypeMember } from './i-sdk-json-type-member.js';

/**
 * A type in a declaration, in the language's own node set: `TSTypeUnion`, `PythonTypeReference`,
 * `GoTypePointer` (F45, D221).
 *
 * @remarks
 * The kinds and field names are those docs-ui switches on, read for shape only (docs-platform
 * `packages/docs-ui/src/languages/typescript.tsx:110-247`, `python.tsx:20-123`,
 * `go.tsx:40-122@5ae2b1f`). Each kind fills the fields it needs.
 */
export interface ISdkJsonTypeNode {
  /** The node kind, `<language><Type…>`. */
  kind: string;
  /** A TypeScript reference's name. */
  ident?: string;
  /** A Python or Go reference's name. */
  typeName?: string;
  /** The declaration a reference names, as `decls` keys it; absent for a type SDKJSON does not declare. */
  $ref?: string;
  /** A reference's type arguments; absent when it has none. */
  typeParameters?: readonly ISdkJsonTypeNode[];
  /** An array's item. */
  elementType?: ISdkJsonTypeNode;
  /** A Go map's key. */
  indexType?: ISdkJsonTypeNode;
  /** A Go or Python map's value. */
  itemType?: ISdkJsonTypeNode;
  /** What a Go pointer points to. */
  inner?: ISdkJsonTypeNode;
  /** A TypeScript union's or intersection's types. */
  types?: readonly ISdkJsonTypeNode[];
  /** A TypeScript object type's members. */
  members?: readonly ISdkJsonTypeMember[];
  /** A literal: the value, or for Python the value in an object (`type.literal.value`). */
  literal?: string | number | boolean | ISdkJsonLiteralValue;
}
