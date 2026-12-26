import type { TypeReference } from './i-type-reference.js';

/**
 * One error response an operation declares (F45, R68, M20 task 1573). No SDK writes a type for it; the docs show it.
 */
export interface IErrorResponseModel {
  /** Its key in the operation's `responses`: a code such as `404`, a range such as `4XX`, or `default`. */
  status: string;
  /** Its description, Markdown from the spec, or `null` for none or an empty one. */
  description: string | null;
  /** The type of its JSON body, or `null` when it has none. */
  type: TypeReference | null;
  /**
   * The JSON pointer of the body's schema: the component's when the body is a `$ref` to one, so the operations that
   * share an error share its pointer; `null` with {@link type}.
   */
  schemaPointer: string | null;
}
