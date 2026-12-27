/**
 * One HTTP response a snippet is shown with: `snippetResponses.http[<stainlessPath>][<name>][]`
 * (F45, D172, E-19).
 *
 * @remarks
 * docs-ui reads the first entry's `.content` (docs-platform `packages/docs-ui/src/markdown/utils.ts:43-50@5ae2b1f`).
 * `status` and `contentType` are appendix 1 §D's fields (UNCONFIRMED beyond `content`).
 */
export interface ISdkJsonSnippetResponse {
  /** The HTTP status: the method's first 2xx status, else 200. */
  status: number;
  /** The response body as JSON text, two-space indented. */
  content: string;
  /** The body's media type: the method's response media type, else `application/json`. */
  contentType: string;
}
