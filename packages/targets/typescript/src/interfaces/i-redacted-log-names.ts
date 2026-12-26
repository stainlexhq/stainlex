/** The names an SDK sends its API keys under, whose values its log hides (F18 contract 8). */
export interface IRedactedLogNames {
  /** The header names, a cookie key's among them. */
  readonly headers: readonly string[];
  /** The query parameter names. */
  readonly queries: readonly string[];
}
