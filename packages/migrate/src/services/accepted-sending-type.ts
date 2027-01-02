import { ModelWireUse } from '@stainlex/sdk-model';
import {
  type IPublicSurface,
  type ISurfaceChange,
  type ISurfaceSymbol,
  SurfaceChangeKind,
  SurfaceSymbolKind,
} from '@stainlex/surface';

import type { ISendingTypeCheck } from '../interfaces/i-sending-type-check.js';
import { rewriteSymbolTypes } from './accepted-drift-symbol-text.js';

/** A name in a type text, with the namespaces before it, that ends in `Param`. */
const sendingNamePattern = /(?<![\w$."'])[A-Za-z_$][\w$.]*Param(?![\w$"'])/g;

/** What a type's form for sending adds to the type's name. */
const sendingSuffix = 'Param';

/**
 * Drops the suffix of a sending type's name.
 *
 * @param name - the name, such as `VolumeMountParam`.
 * @returns the type's own name.
 */
function toOwnName(name: string): string {
  return name.slice(0, -sendingSuffix.length);
}

/**
 * Lists the sending types that a symbol's type names.
 *
 * @param symbol - the symbol.
 * @returns each name once.
 */
function listSendingNames(symbol: ISurfaceSymbol): Set<string> {
  return new Set(symbol.typeText.match(sendingNamePattern) ?? []);
}

/**
 * Reads a symbol as if it named the types themselves rather than their forms for sending.
 *
 * @param symbol - T1's symbol.
 * @param names - the sending types to read so.
 * @returns the symbol with each name replaced.
 */
function readAsOwnTypes(symbol: ISurfaceSymbol, names: ReadonlySet<string>): ISurfaceSymbol {
  return rewriteSymbolTypes(symbol, (text) =>
    text.replaceAll(sendingNamePattern, (name) => (names.has(name) ? toOwnName(name) : name)),
  );
}

/**
 * Lists a declaration and everything below it, by path relative to the declaration.
 *
 * @param surface - the surface.
 * @param name - the declaration's name, or its whole path.
 * @returns the symbols; the declaration itself is at the empty path. Empty when nothing has the name.
 */
function indexDeclaration(surface: IPublicSurface, name: string): Map<string, ISurfaceSymbol> {
  const paths = surface.symbols
    .filter(({ path, owner }) => owner === null && (path === name || path.endsWith(`.${name}`)))
    .map(({ path }) => path);
  const index = new Map<string, ISurfaceSymbol>();
  for (const symbol of surface.symbols) {
    const declarationPath = paths.find(
      (path) =>
        symbol.path === path ||
        symbol.path.startsWith(`${path}#`) ||
        symbol.path.startsWith(`${path}.`),
    );
    if (declarationPath !== undefined) {
      index.set(symbol.path.slice(declarationPath.length), symbol);
    }
  }
  return index;
}

/**
 * Says whether a caller can send what it sent before through one part of a sending type.
 *
 * @param before - the same part of the type itself in G0, or `undefined` when it has none.
 * @param after - the part in T1.
 * @param check - the surfaces, the rules and the types already looked at.
 * @returns whether the compatibility rules judge the part no break at the request position.
 */
function isPartSendable(
  before: ISurfaceSymbol | undefined,
  after: ISurfaceSymbol,
  check: ISendingTypeCheck,
): boolean {
  const names = listSendingNames(after);
  const head = { ...readAsOwnTypes(after, names), position: ModelWireUse.request };
  const change: ISurfaceChange = {
    kind: before === undefined ? SurfaceChangeKind.added : SurfaceChangeKind.changed,
    path: after.path,
    renamedFrom: null,
    base: before === undefined ? null : { ...before, position: ModelWireUse.request },
    head,
  };
  return !check.isBreaking(change) && [...names].every((name) => isSendingForm(name, check));
}

/**
 * Says whether a name of T1 is a new type's form for sending: G0 has the type and not the form, and
 * the form takes all that the type holds, apart from fields it leaves out. Those are noted, since they
 * are what can break a caller (D279, 3).
 *
 * @param name - the name.
 * @param check - the surfaces, the rules and what was found so far.
 * @returns whether it is.
 */
function isSendingForm(name: string, check: ISendingTypeCheck): boolean {
  if (check.seenNames.has(name)) {
    return true;
  }
  check.seenNames.add(name);
  const { base, head } = check.surfaces;
  const ownType = indexDeclaration(base, toOwnName(name));
  const sendingForm = indexDeclaration(head, name);
  if (ownType.size === 0 || sendingForm.size === 0 || indexDeclaration(base, name).size > 0) {
    return false;
  }
  for (const [relativePath, { kind }] of ownType) {
    if (!sendingForm.has(relativePath) && kind === SurfaceSymbolKind.property) {
      check.omittedFields.push(`${name}${relativePath}`);
    }
  }
  return [...sendingForm].every(([relativePath, symbol]) =>
    isPartSendable(ownType.get(relativePath), symbol, check),
  );
}

/**
 * Says whether a change is only that a request names types' forms for sending, `FooParam` for `Foo`
 * (D279, 3).
 *
 * @param base - G0's symbol.
 * @param head - T1's symbol.
 * @param check - the surfaces and the rules; the fields that the forms leave out are added to it.
 * @returns whether nothing else changed in a way that can break a caller.
 * @remarks
 * Read from the code, never from a list of names: the type must be in G0, its form must be new in T1,
 * and the compatibility rules must judge every part of the form, and the changed symbol itself once it
 * names the types themselves, no break.
 */
export function namesOnlySendingForms(
  base: ISurfaceSymbol,
  head: ISurfaceSymbol,
  check: ISendingTypeCheck,
): boolean {
  const namesBefore = listSendingNames(base);
  const names = new Set([...listSendingNames(head)].filter((name) => !namesBefore.has(name)));
  const change: ISurfaceChange = {
    kind: SurfaceChangeKind.changed,
    path: head.path,
    renamedFrom: null,
    base,
    head: readAsOwnTypes(head, names),
  };
  return (
    names.size > 0 &&
    !check.isBreaking(change) &&
    [...names].every((name) => isSendingForm(name, check))
  );
}
