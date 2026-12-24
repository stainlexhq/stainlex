/**
 * The Overlay 1.0 target expressions `OverlayTransformService` passes to a transform unchanged: a
 * root followed only by member names, wildcards and non-negative indices (U-M19-2).
 *
 * @remarks
 * UNCONFIRMED, as the M19 design marks it (appendix 2 §12, U-M19-2): whether every Overlay 1.0
 * JSONPath (RFC 9535) target selects the same nodes under JSONPath-Plus, the dialect transforms
 * use (F5). Inside this subset the two read the same text the same way: `$`, `.name` (RFC 9535
 * member-name shorthand, ASCII only), `.*`, `[*]`, `[n]` and a quoted `['name']` or `["name"]`
 * holding no quote, backslash or backtick (the escapes the two dialects spell differently).
 * Anything else (filters, recursive descent, slices, unions, negative indices, escapes, functions)
 * is refused as `Import/UntranslatableOverlay` rather than guessed.
 */
export const translatableOverlayTarget =
  /^\$(?:\.[A-Za-z_][A-Za-z0-9_]*|\.\*|\[\*\]|\[(?:0|[1-9][0-9]*)\]|\['[^'"\\`]*'\]|\["[^'"\\`]*"\])*$/;

/** A filter selector, `[?…]`, in either dialect. */
export const overlayFilterSelector = /\[\s*\?/;

/** Recursive descent, `..`. */
export const overlayRecursiveDescent = '..';
