import { SurfaceChangeKind } from '../enums/surface-change-kind.enum.js';
import type { IKeyedPair } from '../interfaces/i-keyed-pair.js';
import type { IPublicSurface } from '../interfaces/i-public-surface.js';
import type { IRenameCandidates } from '../interfaces/i-rename-candidates.js';
import type { ISurfaceChange } from '../interfaces/i-surface-change.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';
import {
  listOwnerMoves,
  relocateMembers,
  restoreBaseSymbols,
  toOwnerMoveChanges,
} from './surface-owner-moves.js';
import { compareOrdinal } from './surface-type-text.js';

/** The separators a path joins its segments with: `.` for a static member, `#` for an instance one. */
const pathSeparators = /[.#]/g;

/**
 * Pairs two keyed lists, in ordinal key order.
 *
 * @param bases - the base side's entries.
 * @param heads - the head side's entries.
 * @param keyOf - gives an entry's key; keys are unique within one side.
 * @returns each key with its entry on each side (`undefined` where absent).
 */
export function pairByKey<T>(
  bases: readonly T[],
  heads: readonly T[],
  keyOf: (entry: T) => string,
): Array<IKeyedPair<T>> {
  const baseByKey = new Map(bases.map((entry) => [keyOf(entry), entry]));
  const headByKey = new Map(heads.map((entry) => [keyOf(entry), entry]));
  const keys = [...new Set([...baseByKey.keys(), ...headByKey.keys()])];
  return keys.sort(compareOrdinal).map((key) => ({
    key,
    base: baseByKey.get(key),
    head: headByKey.get(key),
  }));
}

/**
 * Writes everything a symbol is but its path, so two symbols compare equal exactly when a caller
 * sees no difference between them: the kind, the type text, the optional, nullable, type-only and
 * protected flags and every parameter, its name included (whether a renamed parameter matters is for
 * a target's compatibility rules to judge).
 *
 * @param symbol - the symbol.
 * @returns the text.
 */
function describeFields(symbol: ISurfaceSymbol): string {
  const parameters = symbol.parameters.map((parameter) => [
    parameter.name,
    parameter.passing,
    parameter.isOptional,
  ]);
  return JSON.stringify([
    symbol.kind,
    symbol.typeText,
    symbol.isOptional,
    symbol.isNullable,
    symbol.isTypeOnly,
    symbol.isProtected,
    parameters,
  ]);
}

/**
 * Lists the paths a symbol sits below: each prefix of its path that ends before a separator
 * (`Client.messages.create` sits below `Client` and `Client.messages`).
 *
 * @param path - the symbol's path.
 * @returns the owner paths, outermost first; the last one is its parent.
 */
function listOwnerPaths(path: string): string[] {
  return [...path.matchAll(pathSeparators)].map((separator) => path.slice(0, separator.index));
}

/**
 * Indexes a surface's symbols under every path they sit below.
 *
 * @param symbols - the surface's symbols.
 * @returns the symbols below each owner path, by that path.
 */
function indexDescendants(symbols: readonly ISurfaceSymbol[]): Map<string, ISurfaceSymbol[]> {
  const descendantsByOwner = new Map<string, ISurfaceSymbol[]>();
  for (const symbol of symbols) {
    for (const owner of listOwnerPaths(symbol.path)) {
      const descendants = descendantsByOwner.get(owner) ?? [];
      descendants.push(symbol);
      descendantsByOwner.set(owner, descendants);
    }
  }
  return descendantsByOwner;
}

/** What stands in a pairing key for the symbol's own name. */
const ownNameToken = '<self>';

/** Every identifier of a type text. */
const identifierPattern = /[\p{L}_$][\p{L}\p{N}_$]*/gu;

/**
 * Writes a symbol's own name out of a member, so a type whose members name it (`parent: Account`) still pairs with the
 * same type under another name. Go's response structs name themselves in their metadata as well (`JSON accountJSON`).
 *
 * \param member - the symbol itself, or one below it.
 * \param ownName - the last segment of the symbol's path.
 * \returns the member, each whole mention of the name in its type text replaced.
 */
function eraseOwnName(member: ISurfaceSymbol, ownName: string): ISurfaceSymbol {
  const metadataName = `${ownName.charAt(0).toLowerCase()}${ownName.slice(1)}JSON`;
  return {
    ...member,
    typeText: member.typeText.replaceAll(identifierPattern, (identifier) =>
      identifier === ownName || identifier === metadataName ? ownNameToken : identifier,
    ),
  };
}

/**
 * Writes a symbol's rename-pairing key: its parent path, its own fields, and each descendant's path
 * relative to it with its fields, its own name left out of them. Two symbols share a key when they sit
 * under one parent with an identical member set (design §3.1.3).
 *
 * @param symbol - the symbol.
 * @param descendantsByOwner - its surface's {@link indexDescendants}.
 * @returns the key.
 */
function writePairingKey(
  symbol: ISurfaceSymbol,
  descendantsByOwner: ReadonlyMap<string, readonly ISurfaceSymbol[]>,
): string {
  const ownName = symbol.path.split(pathSeparators).pop() ?? '';
  const members = (descendantsByOwner.get(symbol.path) ?? [])
    .map(
      (member) =>
        `${member.path.slice(symbol.path.length)} ${describeFields(eraseOwnName(member, ownName))}`,
    )
    .sort(compareOrdinal);
  const parent = listOwnerPaths(symbol.path).pop() ?? '';
  return [parent, describeFields(eraseOwnName(symbol, ownName)), ...members].join('\n');
}

/**
 * Indexes one side's one-sided symbols for rename pairing.
 *
 * @param symbols - the removed or the added symbols, in ordinal path order.
 * @param surface - that side's whole surface, whose descendants make up each candidate's members.
 * @returns the candidates.
 */
function indexCandidates(symbols: ISurfaceSymbol[], surface: IPublicSurface): IRenameCandidates {
  const descendantsByOwner = indexDescendants(surface.symbols);
  const keyByPath = new Map<string, string>();
  const symbolsByKey = new Map<string, ISurfaceSymbol[]>();
  for (const symbol of symbols) {
    const key = writePairingKey(symbol, descendantsByOwner);
    keyByPath.set(symbol.path, key);
    const sharers = symbolsByKey.get(key) ?? [];
    sharers.push(symbol);
    symbolsByKey.set(key, sharers);
  }
  return { symbols, keyByPath, symbolsByKey, descendantsByOwner, absorbedPaths: new Set() };
}

/**
 * Lists the candidates of one pairing key that no rename has covered yet.
 *
 * @param candidates - one side's candidates.
 * @param key - the pairing key.
 * @returns the candidates still free.
 */
function listFreeCandidates(candidates: IRenameCandidates, key: string): ISurfaceSymbol[] {
  return (candidates.symbolsByKey.get(key) ?? []).filter(
    (symbol) => !candidates.absorbedPaths.has(symbol.path),
  );
}

/**
 * Marks a paired symbol and everything below it as covered by its rename.
 *
 * @param candidates - its side's candidates.
 * @param symbol - the paired symbol.
 */
function absorb(candidates: IRenameCandidates, symbol: ISurfaceSymbol): void {
  candidates.absorbedPaths.add(symbol.path);
  for (const descendant of candidates.descendantsByOwner.get(symbol.path) ?? []) {
    candidates.absorbedPaths.add(descendant.path);
  }
}

/**
 * Pairs removed with added symbols as renames. A removed symbol pairs only when its key is shared by
 * exactly one free removed and one free added symbol, so an ambiguous pairing is never guessed.
 * Candidates are taken in ordinal path order, so a container pairs before its members, which its
 * rename then covers: one renamed type is one change.
 *
 * @param removed - the base's candidates.
 * @param added - the head's candidates.
 * @returns the `renamed` changes; the paired symbols are absorbed on both sides.
 */
function pairRenames(removed: IRenameCandidates, added: IRenameCandidates): ISurfaceChange[] {
  const renames: ISurfaceChange[] = [];
  for (const symbol of removed.symbols) {
    if (removed.absorbedPaths.has(symbol.path)) {
      continue;
    }
    const key = removed.keyByPath.get(symbol.path) ?? '';
    const [renamedTo, ...otherHeads] = listFreeCandidates(added, key);
    const isUnique = listFreeCandidates(removed, key).length === 1 && otherHeads.length === 0;
    if (renamedTo !== undefined && isUnique) {
      renames.push({
        kind: SurfaceChangeKind.renamed,
        path: renamedTo.path,
        renamedFrom: symbol.path,
        base: symbol,
        head: renamedTo,
      });
      absorb(removed, symbol);
      absorb(added, renamedTo);
    }
  }
  return renames;
}

/**
 * Folds the members of a brand-new declaration into its one `added` change, the way a rename covers
 * the members of a renamed type. A symbol that sits below another added symbol is covered, unless it
 * is a member of a declaration the base already had (found by declaration identity, not by path): a
 * member added to an existing type stays its own change even when the type's listing moved.
 *
 * @param added - the head's candidates; the covered symbols are absorbed.
 * @param baseDeclarations - the identities of the declarations whose members the base lists.
 */
function absorbNewMembers(added: IRenameCandidates, baseDeclarations: ReadonlySet<string>): void {
  const addedPaths = new Set(
    added.symbols.filter((symbol) => !added.absorbedPaths.has(symbol.path)).map(({ path }) => path),
  );
  for (const symbol of added.symbols) {
    const isNewDeclaration =
      symbol.owner === null || !baseDeclarations.has(symbol.owner.declaration);
    if (isNewDeclaration && listOwnerPaths(symbol.path).some((owner) => addedPaths.has(owner))) {
      added.absorbedPaths.add(symbol.path);
    }
  }
}

/**
 * Reports the candidates no rename covered as removed or added.
 *
 * @param candidates - one side's candidates.
 * @param kind - `removed` for the base's, `added` for the head's.
 * @returns the changes.
 */
function listUnpaired(candidates: IRenameCandidates, kind: SurfaceChangeKind): ISurfaceChange[] {
  const isRemoved = kind === SurfaceChangeKind.removed;
  return candidates.symbols
    .filter((symbol) => !candidates.absorbedPaths.has(symbol.path))
    .map((symbol) => ({
      kind,
      path: symbol.path,
      renamedFrom: null,
      base: isRemoved ? symbol : null,
      head: isRemoved ? null : symbol,
    }));
}

/**
 * Diffs two public surfaces of one target into neutral changes (design §3.1.3), before a target's
 * compatibility rules judge them.
 *
 * @remarks
 * First, a declaration whose members are listed under another owner path in the head (a same-name
 * re-export at a shallower path took over the listing) is one `ownerMoved` change, and its members
 * are compared at their head paths, so a move is never every member removed and added. A member that
 * went missing in the move is still `removed`, at the path the base held.
 *
 * Symbols are matched by path. A path on both sides whose fields differ is `changed`. A path on one
 * side only is `removed` or `added`, unless it pairs as `renamed`: a removed and an added symbol under
 * one parent with an identical member set (their own fields, and every symbol below them at the same
 * relative path with the same fields), when that pairing is unique. A rename covers the members below
 * the paired symbols, so a renamed type is one change.
 *
 * Only a symbol pairs. A path segment that is no symbol of its own (the resource `messages` in
 * `Client.messages.create`, which the surface holds as the property `Client#messages`) is not
 * paired: renaming it gives each method below it a new parent, so each reads as removed and added.
 * A leaf pairs on its fields alone, so two unrelated members of one type and one type text, one
 * removed and one added in the same release, read as a rename; the compatibility rules judge it.
 *
 * A symbol added below another added symbol (the members of a new type) is not reported: the new
 * type is one `added` change. A member of a declaration the base already had is always reported, even
 * when its type's listing moved to a new owner path.
 */
export class SurfaceDiffService {
  /**
   * Diffs a base surface against a head surface.
   *
   * @param base - the surface before the change.
   * @param head - the surface after it.
   * @returns the changes, sorted by ordinal path (a rename's head path).
   */
  diff(base: IPublicSurface, head: IPublicSurface): ISurfaceChange[] {
    const moves = listOwnerMoves(base.symbols, head.symbols);
    const relocated = relocateMembers(base.symbols, moves);
    const aligned = { ...base, symbols: relocated };
    const pairs = pairByKey(aligned.symbols, head.symbols, (symbol) => symbol.path);
    const changes = pairs.flatMap(({ key, base: before, head: after }): ISurfaceChange[] => {
      const isChanged =
        before !== undefined &&
        after !== undefined &&
        describeFields(before) !== describeFields(after);
      return isChanged
        ? [
            {
              kind: SurfaceChangeKind.changed,
              path: key,
              renamedFrom: null,
              base: before,
              head: after,
            },
          ]
        : [];
    });
    const removed = indexCandidates(
      pairs.flatMap((pair) =>
        pair.head === undefined && pair.base !== undefined ? [pair.base] : [],
      ),
      aligned,
    );
    const added = indexCandidates(
      pairs.flatMap((pair) =>
        pair.base === undefined && pair.head !== undefined ? [pair.head] : [],
      ),
      head,
    );
    const renames = pairRenames(removed, added);
    absorbNewMembers(
      added,
      new Set(base.symbols.flatMap(({ owner }) => (owner === null ? [] : [owner.declaration]))),
    );
    const alignedChanges = [
      ...changes,
      ...renames,
      ...listUnpaired(removed, SurfaceChangeKind.removed),
      ...listUnpaired(added, SurfaceChangeKind.added),
    ];
    return [
      ...toOwnerMoveChanges(moves, base.symbols, head.symbols),
      ...restoreBaseSymbols(alignedChanges, base.symbols, relocated),
    ].sort((left, right) => compareOrdinal(left.path, right.path));
  }
}
