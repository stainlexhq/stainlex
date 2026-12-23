import { SurfaceChangeKind } from '../enums/surface-change-kind.enum.js';
import type { ISurfaceChange } from '../interfaces/i-surface-change.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';

/**
 * Names each flag that flipped between a symbol's base and head, so a verdict that comes from a flag
 * alone (`Owner` to `Owner`, `int` to `int`) says why. Other callers, such as a position-aware policy,
 * reuse it to word a flip the same way.
 *
 * @param base - the symbol as the base surface has it.
 * @param head - the symbol as the head surface has it.
 * @returns the flips in a fixed order, such as `optional → required` or `nullable added`; empty when no
 *   flag flipped.
 */
export function describeFlagFlips(base: ISurfaceSymbol, head: ISurfaceSymbol): string[] {
  const flips: string[] = [];
  if (base.isOptional !== head.isOptional) {
    flips.push(base.isOptional ? 'optional → required' : 'required → optional');
  }
  if (base.isNullable !== head.isNullable) {
    flips.push(base.isNullable ? 'nullable removed' : 'nullable added');
  }
  return flips;
}

/**
 * Writes a changed symbol's clause: both type texts, then the flag flips in parentheses when any.
 *
 * @param change - a `changed` change.
 * @returns the clause.
 */
function describeChanged(change: ISurfaceChange): string {
  const clause = `${change.path} changed from ${change.base?.typeText ?? 'its base type'} to ${change.head?.typeText ?? 'its head type'}`;
  const flips =
    change.base !== null && change.head !== null ? describeFlagFlips(change.base, change.head) : [];
  return flips.length === 0 ? clause : `${clause} (${flips.join('; ')})`;
}

/** Writes the clause for each kind of change, naming both paths of a rename and both types of a change. */
const changeDescribers: Readonly<Record<SurfaceChangeKind, (change: ISurfaceChange) => string>> = {
  [SurfaceChangeKind.removed]: (change) => `${change.path} was removed`,
  [SurfaceChangeKind.added]: (change) => `${change.path} was added`,
  [SurfaceChangeKind.renamed]: (change) =>
    `${change.renamedFrom ?? change.path} was renamed to ${change.path}`,
  [SurfaceChangeKind.ownerMoved]: (change) =>
    `members of ${change.renamedFrom ?? change.path} moved to ${change.path}`,
  [SurfaceChangeKind.changed]: describeChanged,
};

/**
 * Says what happened to a symbol, in the words every surface diagnostic uses (`stainlex diff`'s
 * `Breaking/SurfaceChanged`, `adopt`'s `Adoption/PublicSurfaceDrift`).
 *
 * @param change - the change.
 * @returns a clause that starts with the symbol, such as `Client.messages.create was removed`.
 */
export function describeSurfaceChange(change: ISurfaceChange): string {
  return changeDescribers[change.kind](change);
}
