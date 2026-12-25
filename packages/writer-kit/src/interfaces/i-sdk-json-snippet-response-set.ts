import type { ISdkJsonSnippetResponse } from './i-sdk-json-snippet-response.js';

/**
 * The responses of one method's snippets, keyed as the snippets are: `default`, then one
 * `custom:<name>` per `x-stainless-examples` entry that shows a response (F45, D174, E-17, E-19).
 */
export type ISdkJsonSnippetResponseSet = {
  readonly default: readonly ISdkJsonSnippetResponse[];
} & Readonly<Record<`custom:${string}`, readonly ISdkJsonSnippetResponse[]>>;
