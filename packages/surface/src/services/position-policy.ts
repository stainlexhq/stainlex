import { ModelWireUse } from '@stainlex/sdk-model';

import { CompatibilityVerdict } from '../enums/compatibility-verdict.enum.js';
import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import type { ISurfaceChange } from '../interfaces/i-surface-change.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';

/*
 * The one breaking-change policy every target shares (F41, design 3 §10.2, H-22 (a)): a change is
 * judged by the side of the wire it is on, as oasdiff judges an OpenAPI change. Each target's rules
 * keep only the language facts (how a TypeScript union, a Python `Literal` or a Go enum constant lists
 * its values) and ask this policy what a widened, narrowed or newly required value means.
 *
 * @remarks
 * - A request value (what a caller sends) may accept more: a widened type, a new enum value, a value
 *   made optional or nullable is `additive`; a narrowed type, a removed value, a value made required
 *   or non-nullable, a new required property is `breaking`.
 * - A response value (what a caller reads) may promise more: a narrowed type, a removed value, a
 *   value made required or non-nullable, a new required property is `additive`; a widened type, an
 *   added value of a closed enum (one the spec declares; Go's open string type included, ruling Q3),
 *   a value made optional or nullable is `breaking`.
 * - `both`, and a symbol with no recorded position, take the stricter verdict of the two.
 *
 * Checked against oasdiff's published rules (read 2026-12-23): NULLABILITY.md (a response that
 * becomes nullable is an error, a request that does is info), EXTENSIBLE-ENUM.md (a value added to an
 * open enum in a response is info, so to a closed one it is not), WHAT-IS-BREAKING.md (adding a
 * required request property is breaking).
 */

/**
 * Resolves the position a change is judged at: the head's and the base's when they agree, `both`
 * when they differ (a type that moved between sides is judged by the stricter verdict of the two),
 * the one recorded when only one is, else `both`.
 *
 * @param change - the change.
 * @returns the position.
 */
export function resolveChangePosition(change: ISurfaceChange): ModelWireUse {
  const recorded = [change.head?.position, change.base?.position].filter(
    (position): position is ModelWireUse => position !== undefined && position !== null,
  );
  const [first] = recorded;
  return first !== undefined && recorded.every((position) => position === first)
    ? first
    : ModelWireUse.both;
}

/**
 * Judges a value that now accepts more than it did (a union member or enum value added, `null`
 * allowed).
 *
 * @param position - where the value sits.
 * @returns `additive` in a request, else `breaking`.
 */
export function judgeWidened(position: ModelWireUse): CompatibilityVerdict {
  return position === ModelWireUse.request
    ? CompatibilityVerdict.additive
    : CompatibilityVerdict.breaking;
}

/**
 * Judges a value that now accepts less than it did (a union member or enum value removed, `null`
 * no longer allowed).
 *
 * @param position - where the value sits.
 * @returns `additive` in a response, else `breaking`.
 */
export function judgeNarrowed(position: ModelWireUse): CompatibilityVerdict {
  return position === ModelWireUse.response
    ? CompatibilityVerdict.additive
    : CompatibilityVerdict.breaking;
}

/**
 * Judges a change of a type's alternatives: the members of its union, a closed enum's values.
 *
 * @param before - the base's alternatives.
 * @param after - the head's.
 * @param position - where the type sits.
 * @returns `neutral` for the same alternatives, {@link judgeWidened} when only some were added,
 *   {@link judgeNarrowed} when only some were removed, `breaking` when both happened or one side lists
 *   none (an empty type text, such as an untyped Python parameter, names no values to compare, so a
 *   change to or from it is another type).
 */
export function judgeAlternatives(
  before: ReadonlySet<string>,
  after: ReadonlySet<string>,
  position: ModelWireUse,
): CompatibilityVerdict {
  if (before.size === 0 || after.size === 0) {
    return CompatibilityVerdict.breaking;
  }
  const isWidened = [...after].some((alternative) => !before.has(alternative));
  const isNarrowed = [...before].some((alternative) => !after.has(alternative));
  if (isWidened && isNarrowed) {
    return CompatibilityVerdict.breaking;
  }
  if (isWidened) {
    return judgeWidened(position);
  }
  return isNarrowed ? judgeNarrowed(position) : CompatibilityVerdict.neutral;
}

/**
 * Judges a value whose widening flag flipped: `isOptional` (a value may be left out) or `isNullable`
 * (it may be null). Set, the flag widens the value (a reader may see it missing or null); cleared,
 * it narrows it (a caller must now pass a value, or one that is not null).
 *
 * @param before - the base's flag.
 * @param after - the head's.
 * @param position - where the value sits.
 * @returns {@link judgeWidened} when set, {@link judgeNarrowed} when cleared, `neutral` when the flag
 *   did not flip.
 */
export function judgeWideningFlag(
  before: boolean,
  after: boolean,
  position: ModelWireUse,
): CompatibilityVerdict {
  if (before === after) {
    return CompatibilityVerdict.neutral;
  }
  return after ? judgeWidened(position) : judgeNarrowed(position);
}

/**
 * Judges a symbol the head added. A required property narrows what a request accepts (a caller must
 * now pass it) and promises more in a response; anything else is `additive`.
 *
 * @param added - the added symbol.
 * @param position - where it sits.
 * @returns the verdict.
 */
export function judgeAddedSymbol(
  added: ISurfaceSymbol | null,
  position: ModelWireUse,
): CompatibilityVerdict {
  const isRequiredProperty = added?.kind === SurfaceSymbolKind.property && !added.isOptional;
  return isRequiredProperty ? judgeNarrowed(position) : CompatibilityVerdict.additive;
}
