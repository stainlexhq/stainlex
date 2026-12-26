/**
 * One error response a method declares (`resources.*.methods.*.errorResponses`, F45, R68, M20 task 1573).
 *
 * @remarks
 * Stainlex's own addition: a reader of Stainless's shape finds nothing changed and may ignore it.
 */
export interface ISdkJsonErrorResponse {
  /** The status as the spec has it: `404`, `4XX` or `default`. */
  status: string;
  /** The media type of its body, or `null` when it has none. */
  mediaType: string | null;
  /** Its description, Markdown from the spec, or `null`. */
  description: string | null;
  /** The path of its body's declaration in `decls.http`, which names the model or holds the fields; `null` for none. */
  declaration: string | null;
}
