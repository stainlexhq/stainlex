import type { ISdkJsonDeclaration } from './i-sdk-json-declaration.js';
import type { ISdkJsonTypeNode } from './i-sdk-json-type-node.js';

/** A constraint's value in SDKJSON. */
export type SdkJsonConstraintValue = string | number | boolean;

/**
 * A declaration of a type, a field, an argument, a response or an enum value, in one language
 * (`decls[<language>][<path>]`, F45, D221).
 *
 * @remarks
 * Written from the SDK's own generated source, joined to the SDK model for what the source does not
 * say. `children` holds the paths of other declarations, as docs-ui walks them (docs-platform
 * `packages/docs-ui/src/components/sdk.tsx:179-335`, `markdown/index.ts:18-37@5ae2b1f`).
 */
export interface ISdkJsonTypeDeclaration extends ISdkJsonDeclaration {
  /** The source's declaration on one line: `closed_at?: string | null`. */
  text: string;
  /** Its name; absent for a TypeScript property, which has a `key`, and for a bare type. */
  ident?: string;
  /** A TypeScript property's name. */
  key?: string;
  /** Its type; absent for a type with fields, whose fields are its children. */
  type?: ISdkJsonTypeNode;
  /** The type as the source writes it, on one line; absent with `type`. */
  typeText?: string;
  /** A Go enum constant's value. */
  value?: string | number | boolean;
  /** Whether a caller may leave it out, as the source says it. */
  optional?: boolean;
  /** Whether it may be null on the wire. */
  nullable?: boolean;
  /** The deprecation message, `true` for one without a message; absent when it is not deprecated. */
  deprecated?: string | boolean;
  /** Its description; absent when it has none. */
  docstring?: string;
  /**
   * What the spec limits it to: `minimum`, `maxLength`, `pattern`, `format`, and its `default`, a list or an object as
   * JSON (M20 task 1573); absent for nothing.
   */
  constraints?: Readonly<Record<string, SdkJsonConstraintValue>>;
  /**
   * Its `default` as JSON, when that is a string, whose bare text reads like a number or like nothing; absent for any
   * other default. Stainlex's own field.
   */
  defaultJson?: string;
  /** The JSON pointer of its schema or parameter; absent when the SDK model gives none. */
  oasRef?: string;
  /** The paths of its fields, variants or values, in the shared field order; empty when it has none. */
  children: readonly string[];
  /** `enum` when the children are values, `union` when they are variants; absent for fields. */
  childrenParentSchema?: string;
  /** The path of the model it is typed by, whose children it shares; absent when it names none. */
  modelPath?: string;
  /**
   * In `decls.http`, the path of the declaration whose children it shares, when that is a schema with no page of its
   * own; absent beside `modelPath` (R76). Stainlex's own field.
   */
  schemaPath?: string;
  /**
   * In `decls.http`, the media type a request body, a response or a parameter written with `content` is sent as; absent
   * for any other declaration, and for a response without a body. Stainlex's own field.
   */
  mediaType?: string;
  /**
   * In `decls.http`, the other media types a request body or a response may be sent as, in spec order; absent when
   * there is none. Stainlex's own field.
   */
  otherMediaTypes?: readonly string[];
  /**
   * In `decls.http`, the OpenAPI `style` and `explode` a parameter's list or object is written with, such as
   * `style: form, explode: false`, when they are not the default for its place. Stainlex's own field.
   */
  parameterStyle?: string;
  /** In `decls.http`, whether only the server sets it: a caller does not send it. Stainlex's own field. */
  readOnly?: boolean;
  /** In `decls.http`, whether only a caller sends it: no response has it. Stainlex's own field. */
  writeOnly?: boolean;
  /** In `decls.http`, the status of a response, as the spec has it. Stainlex's own field. */
  status?: string;
}
