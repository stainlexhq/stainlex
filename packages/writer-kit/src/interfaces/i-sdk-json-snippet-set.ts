import type { ISdkJsonSnippet } from './i-sdk-json-snippet.js';

/**
 * The snippets of one method in one snippet key (`typescript.default`, `http.curl`): the generated or
 * hand-written `default`, then one `custom:<name>` per `x-stainless-examples` entry (F36, D174).
 *
 * @remarks
 * docs-ui lists the keys `default` and `custom:*` and prefers a `custom:default` over `default`
 * (docs-platform `packages/docs-ui/src/contexts/docs.tsx:49-70@5ae2b1f`, E-17).
 */
export type ISdkJsonSnippetSet = { readonly default: ISdkJsonSnippet } & Readonly<
  Record<`custom:${string}`, ISdkJsonSnippet>
>;
