import type { IDeprecationModel } from '@stainlex/sdk-model';

import { goTarget } from './go-target.constant.js';

/** The message Go writes for a deprecation that has none (L:card.go:168@008aeaf, `Deprecated: deprecated`). */
const goUnmessagedDeprecation = 'deprecated';

/**
 * Writes a deprecation as the paragraph a Go doc comment carries: `Deprecated: <message>`, which
 * `gopls` and `staticcheck` read (L:account.go:156@008aeaf, A:betamessagebatch.go:656@80df704).
 *
 * @param deprecation - the deprecation of a method or a field, or `null`.
 * @returns the paragraph, or `null` when it is not deprecated for Go: the message is the `go`
 *   entry, else the default; a deprecation with neither does not reach Go, as for TypeScript, and
 *   one with an empty message reads `deprecated`, as L writes it.
 */
export function toGoDeprecationParagraph(deprecation: IDeprecationModel | null): string | null {
  const message =
    deprecation?.byTarget.find(({ target }) => target === goTarget)?.message ??
    deprecation?.defaultMessage ??
    null;
  return message === null
    ? null
    : `Deprecated: ${message === '' ? goUnmessagedDeprecation : message}`;
}

/**
 * Joins a doc comment's paragraphs and adds a deprecation as the last one, after a blank `//` line,
 * as L writes it under a description (L:card.go:160-168@008aeaf, L:accountactivity.go:135@008aeaf).
 * Where it sits beside an enum's `Any of` line is UNCONFIRMED: no pin shows a deprecated enum field.
 *
 * @param paragraphs - the comment's paragraphs so far; a `null` is skipped.
 * @param deprecation - the deprecation, or `null`.
 * @returns the text, or `null` when there is none.
 */
export function joinGoDoc(
  paragraphs: ReadonlyArray<string | null>,
  deprecation: IDeprecationModel | null,
): string | null {
  const all = [...paragraphs, toGoDeprecationParagraph(deprecation)].filter(
    (paragraph) => paragraph !== null,
  );
  return all.length === 0 ? null : all.join('\n\n');
}
