/**
 * One line of a failed snippet check that names a snippet unit: what the compiler said about it.
 */
export interface ISnippetError {
  /** The unit's stem, such as `accounts.list.default`. */
  stem: string;
  /** The compiler's line, from `snippets/` on, so no machine's directory reaches a diagnostic. */
  line: string;
}
