/** What holds for every call of the API (F50, design part 3 §12 and appendix §D). */
export const apiRules = {
  /**
   * What stands for the id of the page in an address, for a caller that does not know it yet. A server has one page. No id is
   * like it: ours have 12 letters and digits, and so have Statuspage's.
   */
  ownPageId: '-',
  /**
   * The most entries of one answer, and how many there are when the call does not say, as
   * [Statuspage's](https://developer.statuspage.io/) (retrieved 2026-12-29).
   */
  maxListEntries: 100,
  /**
   * What an `Idempotency-Key` may be. Statuspage has no such header; it becomes `change.id`, so it stays short, and
   * readable in the log.
   */
  idempotencyKeyPattern: /^[\x20-\x7e]{1,255}$/,
  /** Says in an answer without a body what `publishing_problem` says in the others. */
  problemHeader: 'Publishing-Problem',
  /** The most levels of a name in a form-encoded body; `incident[metadata][<app>][<key>]` has four. */
  maxFormDepth: 5,
  /** The most names in a form-encoded body, one for each entry of a list. */
  maxFormNames: 1000,
  /** The most levels of `metadata`, its own object included. */
  maxMetadataDepth: 5,
  /** The most characters of `metadata`, written as JSON. */
  maxMetadataLength: 10_000,
  /** How exact `apiToken.lastUsedAt` is, so that a busy key does not write it with every call. */
  lastUseExactnessMs: 60 * 60 * 1000,
} as const;
