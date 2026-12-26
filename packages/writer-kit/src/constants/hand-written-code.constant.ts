import { nodeTargetSynonyms } from '@stainlex/config';
import type { ICodeSnippetModel } from '@stainlex/sdk-model';

/**
 * Finds the code a user wrote by hand in a language.
 *
 * @remarks
 * `node` is `typescript`, as it is for a target: Stainless's own `x-stainless-snippets` example has the
 * keys `python` and `node` (https://www.stainless.com/docs/openapi/extensions/, Wayback, read
 * 2026-12-26). It documents no other second name.
 *
 * @param snippets - an operation's `x-stainless-snippets`, or an example's `request`.
 * @param language - the snippet language.
 * @returns the code, verbatim; the one under the language's own name when it has both; `undefined`
 *   when there is none.
 */
export const findHandWrittenCode = (
  snippets: readonly ICodeSnippetModel[],
  language: string,
): string | undefined =>
  (
    snippets.find(({ target }) => target === language) ??
    snippets.find(({ target }) => nodeTargetSynonyms[target] === language)
  )?.code;
