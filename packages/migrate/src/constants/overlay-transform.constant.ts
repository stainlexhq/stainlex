/**
 * The Overlay 1.0 target expressions `OverlayTransformService` passes to a transform unchanged: a
 * root followed only by member names, wildcards and non-negative indices (U-M19-2).
 *
 * @remarks
 * UNCONFIRMED, as the M19 design marks it (appendix 2 §12, U-M19-2): whether every Overlay 1.0
 * JSONPath (RFC 9535) target selects the same nodes under JSONPath-Plus, the dialect transforms
 * use (F5). The subset is `$`, `.name` (RFC 9535 member-name shorthand, ASCII only), `.*`, `[*]`,
 * `[n]`, and a quoted `['name']` or `["name"]` whose characters are all in
 * `overlayQuotedNameCharacters`. Each of those characters was checked inside a quoted name against
 * jsonpath-plus 11, the version `@stainlex/openapi` resolves (lane review probe and the lane's own,
 * 2026-12-25), and selected the named member as RFC 9535 does. JSONPath-Plus reads `[`, `]`, `;`,
 * `^`, `~`, `%`, `(`, `)`, quotes, backslash and backtick in a quoted name differently (it returns
 * nothing, another node, or throws), so they are left out. Every combination is not proven, so the
 * point stays UNCONFIRMED. Anything else (filters, recursive descent, slices, unions, negative
 * indices, escapes, functions) is refused as `Import/UntranslatableOverlay` rather than guessed.
 */
export const translatableOverlayTarget =
  /^\$(?:\.[A-Za-z_][A-Za-z0-9_]*|\.\*|\[\*\]|\[(?:0|[1-9][0-9]*)\]|\['[\w\-/.*@$,: {}+=!&|<>#?]*'\]|\["[\w\-/.*@$,: {}+=!&|<>#?]*"\])*$/;

/** A filter selector, `[?…]`, in either dialect. */
export const overlayFilterSelector = /\[\s*\?/;

/** Recursive descent, `..`. */
export const overlayRecursiveDescent = '..';

/** The root expression, which a `remove` transform refuses (F5 never removes the document). */
export const overlayRootTarget = '$';

/**
 * The Overlay versions the translator reads: 1.0.x (Overlay 1.0.0, §4.4.1, retrieved 2026-12-25).
 * A later version can add actions (1.1 adds `copy`) whose meaning this translator does not know.
 */
export const supportedOverlayVersion = /^1\.0\.\d+$/;

/**
 * The fields of an Overlay 1.0 Action Object (§4.4.3.1). Any other field that is not an `x-`
 * extension means the action does something the translator cannot carry, so the action is refused.
 */
export const overlayActionFields: readonly string[] = ['target', 'description', 'update', 'remove'];

/** The prefix of a specification extension, which an action may carry without changing its effect. */
export const overlayExtensionPrefix = 'x-';
