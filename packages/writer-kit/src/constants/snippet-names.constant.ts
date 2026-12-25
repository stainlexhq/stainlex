/**
 * The variables a generated snippet names, the README's own (F36, E-10): the result of a call, the
 * item of a page loop, a stream and its event. One place, so every language's snippet and README read
 * alike.
 */
export const snippetNames = {
  /** A call's result, as the README's usage example names it. */
  result: 'response',
  /** The item of a loop over a page. */
  item: 'item',
  /** A streamed call's stream. */
  stream: 'stream',
  /** The item of a loop over a stream. */
  event: 'event',
} as const;

/** A response property a snippet reads with a dot, as `response.label`; any other is left unread. */
export const snippetPropertyPattern = /^[A-Za-z_][A-Za-z0-9_]*$/u;
