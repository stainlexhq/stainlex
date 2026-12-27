import type { IMediaTypeModel } from './i-media-type-model.js';

/**
 * One response an operation declares beside its success: an error, or another answer such as a redirect (F45, R68, M20
 * task 1573). No SDK writes a type for it; the docs show it.
 */
export interface IErrorResponseModel {
  /** Its key in the operation's `responses`: a code such as `404`, a range such as `4XX`, or `default`. */
  status: string;
  /** The media type of its body, such as `application/problem+json`, or `null` when it has none. */
  mediaType: string | null;
  /** Every media type its body may be sent as, in spec order, {@link mediaType} among them; empty when it has none. */
  mediaTypes: readonly IMediaTypeModel[];
  /** Its description, Markdown from the spec, or `null` for none or an empty one. */
  description: string | null;
  /**
   * The JSON pointer of its JSON body's schema, which `ISdkModel.documentedSchemas` types: the component's when the
   * body is a `$ref` to one, so the operations that share an error share its pointer; `null` when it has no JSON body.
   */
  schemaPointer: string | null;
}
