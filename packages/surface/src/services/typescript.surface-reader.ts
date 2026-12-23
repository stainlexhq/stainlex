import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { typescriptBaselineTests } from '../constants/baseline-test-layouts.constant.js';
import { ParameterPassing } from '../enums/parameter-passing.enum.js';
import { SurfaceDeclarationKind } from '../enums/surface-declaration-kind.enum.js';
import { SurfaceMemberKind } from '../enums/surface-member-kind.enum.js';
import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import { SurfaceExtractionException } from '../exceptions/surface-extraction.exception.js';
import type { IBaselineTestFailure } from '../interfaces/i-baseline-test-failure.js';
import type { IBaselineTestLayout } from '../interfaces/i-baseline-test-layout.js';
import type { IPackageManifest } from '../interfaces/i-package-manifest.js';
import type { IPublicSurface } from '../interfaces/i-public-surface.js';
import type { ISdkSurface } from '../interfaces/i-sdk-surface.js';
import type { ISurfaceExport } from '../interfaces/i-surface-export.js';
import type { ISurfaceMember } from '../interfaces/i-surface-member.js';
import type { ISurfaceOwner } from '../interfaces/i-surface-owner.js';
import type { ISurfaceParameter } from '../interfaces/i-surface-parameter.js';
import type { ISurfaceSignature } from '../interfaces/i-surface-signature.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';
import type { ISurfaceType } from '../interfaces/i-surface-type.js';
import type { ISurfaceReader } from '../ports/surface-reader.port.js';
import { parseTscCheckFailures } from './parse-tsc-check-failures.js';
import { identifyDeclaration } from './surface-declaration.js';
import { extractSurface } from './surface-extractor.js';
import { compareOrdinal } from './surface-type-text.js';
import { applySurfacePositions } from './surface-positions.js';

/**
 * Where an SDK's entry module is looked for, relative to its directory, when its `package.json`
 * declares none: a published package's root declarations first, because a consumer compiles against
 * them even when the package also ships `src/`, then a generated SDK's source entry, then a source
 * entry at the root.
 */
const entryCandidates = ['index.d.ts', 'src/index.ts', 'index.ts'];

/**
 * The neutral kind of a declaration, in the order a merged declaration picks its one kind: a class or
 * function merged with a namespace (as a Stainless resource ships) is that class or function, so
 * `namespace` comes last.
 */
const declarationKinds: ReadonlyArray<readonly [SurfaceDeclarationKind, SurfaceSymbolKind]> = [
  [SurfaceDeclarationKind.class, SurfaceSymbolKind.class],
  [SurfaceDeclarationKind.enum, SurfaceSymbolKind.enum],
  [SurfaceDeclarationKind.function, SurfaceSymbolKind.function],
  [SurfaceDeclarationKind.interface, SurfaceSymbolKind.interface],
  [SurfaceDeclarationKind.typeAlias, SurfaceSymbolKind.typeAlias],
  [SurfaceDeclarationKind.variable, SurfaceSymbolKind.variable],
  [SurfaceDeclarationKind.namespace, SurfaceSymbolKind.namespace],
];

/** The neutral kind of each member kind that holds a value; every other member kind is a `method`. */
const valueMemberKinds: ReadonlyMap<SurfaceMemberKind, SurfaceSymbolKind> = new Map([
  [SurfaceMemberKind.property, SurfaceSymbolKind.property],
  [SurfaceMemberKind.indexSignature, SurfaceSymbolKind.property],
  [SurfaceMemberKind.enumMember, SurfaceSymbolKind.constant],
]);

/**
 * Renders a type with its top-level `null` and `undefined` written back, so `T | null` and
 * `T | undefined` read differently. A top-level `undefined` is left out where the slot is optional,
 * since the question token already admits it.
 *
 * @param type - the type.
 * @param isOptional - whether its slot (a member or a parameter) is optional.
 * @returns for example `Item | null`.
 */
function renderType(type: ISurfaceType, isOptional: boolean): string {
  const nullPart = type.isNullable ? ' | null' : '';
  const hasUndefinedPart = type.isUndefinable && !isOptional;
  return `${type.text}${nullPart}${hasUndefinedPart ? ' | undefined' : ''}`;
}

/**
 * Writes a callable's signatures as one type text: one signature reads `(A, B?, ...C) => R`; several
 * overloads read `((A) => R) & ((A, B) => S)`, each in parentheses and in declaration order, so an
 * overload set never reads like a signature returning an intersection. Parameter names are left
 * out, because TypeScript passes by position.
 *
 * @param signatures - the overloads.
 * @returns the text.
 */
function writeSignatures(signatures: readonly ISurfaceSignature[]): string {
  const texts = signatures.map((signature) => {
    const parameters = signature.parameters.map((parameter) => {
      const rest = parameter.isRest ? '...' : '';
      const optional = parameter.isOptional ? '?' : '';
      return `${rest}${renderType(parameter.type, parameter.isOptional)}${optional}`;
    });
    return `(${parameters.join(', ')}) => ${renderType(signature.returnType, false)}`;
  });
  return texts.length > 1 ? texts.map((text) => `(${text})`).join(' & ') : (texts[0] ?? '');
}

/**
 * Lists a callable's parameters across its overloads, by position. A position takes its name and
 * passing from the first overload that has it, and is optional when any overload leaves it out or
 * declares it optional, because a caller may then omit it.
 *
 * @param signatures - the overloads.
 * @returns the parameters.
 */
function mergeParameters(signatures: readonly ISurfaceSignature[]): ISurfaceParameter[] {
  const width = Math.max(0, ...signatures.map((signature) => signature.parameters.length));
  return Array.from({ length: width }, (_, index): ISurfaceParameter => {
    const declared = signatures.flatMap((signature) => signature.parameters[index] ?? []);
    const [first] = declared;
    return {
      name: first?.name ?? '',
      typeText: first === undefined ? '' : renderType(first.type, first.isOptional),
      passing: first?.isRest === true ? ParameterPassing.rest : ParameterPassing.positional,
      isOptional:
        declared.length < signatures.length || declared.some((parameter) => parameter.isOptional),
    };
  });
}

/**
 * Builds a callable symbol: a function, a method, a constructor or a call signature.
 *
 * @param path - the symbol's path.
 * @param kind - its kind.
 * @param signatures - its overloads.
 * @returns the symbol; its type text is the signatures' text, so it carries nullability itself.
 */
function toCallableSymbol(
  path: string,
  kind: SurfaceSymbolKind,
  signatures: readonly ISurfaceSignature[],
): ISurfaceSymbol {
  const [only] = signatures;
  return {
    path,
    kind,
    typeText: writeSignatures(signatures),
    isOptional: false,
    isNullable: false,
    parameters: mergeParameters(signatures),
    returnTypeText:
      signatures.length === 1 && only !== undefined ? renderType(only.returnType, false) : null,
    isTypeOnly: false,
    isProtected: false,
    owner: null,
    position: null,
  };
}

/**
 * Builds a symbol that holds a value of one type: a property, an index signature, a variable or a
 * type alias.
 *
 * @param path - the symbol's path.
 * @param kind - its kind.
 * @param type - its type, if it has one.
 * @param isOptional - whether a caller may leave it out.
 * @returns the symbol; its type text keeps a top-level `null` and `undefined` apart (see
 *   {@link renderType}), and a top-level `null` makes it nullable.
 */
function toValueSymbol(
  path: string,
  kind: SurfaceSymbolKind,
  type: ISurfaceType | null,
  isOptional: boolean,
): ISurfaceSymbol {
  const typeText = type === null ? '' : renderType(type, isOptional);
  const isNullable = type?.isNullable ?? false;
  return {
    path,
    kind,
    typeText,
    isOptional,
    isNullable,
    parameters: [],
    returnTypeText: null,
    isTypeOnly: false,
    isProtected: false,
    owner: null,
    position: null,
  };
}

/**
 * Says whether a caller reaches a member through its declaration itself rather than an instance: a
 * static member, the constructor or an enum member (`Client.constructor`, `Color.Red`).
 *
 * @param member - the member.
 * @returns `true` for a member joined to its owner by `.`; `false` for one joined by `#`.
 */
function isReachedThroughOwner(member: ISurfaceMember): boolean {
  return (
    member.isStatic ||
    member.kind === SurfaceMemberKind.constructor ||
    member.kind === SurfaceMemberKind.enumMember
  );
}

/**
 * Writes a member's path: joined to its owner by `.` when {@link isReachedThroughOwner}, else by `#`.
 *
 * @param owner - the export's path.
 * @param member - the member.
 * @returns the path.
 */
function writeMemberPath(owner: string, member: ISurfaceMember): string {
  return `${owner}${isReachedThroughOwner(member) ? '.' : '#'}${member.name}`;
}

/**
 * Maps one member of an export to a symbol at {@link writeMemberPath}. An index signature is a
 * `property` named by its key type (`Headers#[string]`), an enum member a `constant` whose type text
 * is its value; a call signature is a `method` named `()` and a construct signature a `method`
 * named `new()`.
 *
 * @param owner - the declaration, and the export path its members are listed under.
 * @param member - the member.
 * @returns the symbol, flagged protected when the member is, and owned by `owner`.
 */
function toMemberSymbol(owner: ISurfaceOwner, member: ISurfaceMember): ISurfaceSymbol {
  const path = writeMemberPath(owner.path, member);
  const valueKind = valueMemberKinds.get(member.kind);
  const symbol =
    valueKind === undefined
      ? toCallableSymbol(path, SurfaceSymbolKind.method, member.signatures)
      : toValueSymbol(path, valueKind, member.type, member.isOptional);
  return { ...symbol, isProtected: member.isProtected, owner };
}

/**
 * Maps one export to its symbol: a function is callable, a class or interface reads as its bases, a
 * type alias or variable as its type.
 *
 * @param entry - the export.
 * @returns the symbol.
 */
function toExportSymbol(entry: ISurfaceExport): ISurfaceSymbol {
  const kind =
    declarationKinds.find(([declarationKind]) => entry.kinds.includes(declarationKind))?.[1] ??
    SurfaceSymbolKind.variable;
  if (kind === SurfaceSymbolKind.function) {
    return {
      ...toCallableSymbol(entry.path, kind, entry.signatures),
      isTypeOnly: entry.isTypeOnly,
    };
  }
  const symbol = {
    ...toValueSymbol(entry.path, kind, entry.type, false),
    isTypeOnly: entry.isTypeOnly,
  };
  return entry.type === null ? { ...symbol, typeText: entry.bases.join(', ') } : symbol;
}

/**
 * Orders two exports of one declaration for listing its members: a path whose last segment is the
 * declaration's own name first, then the path with fewer segments, then the ordinally first.
 *
 * @param left - one export.
 * @param right - the other.
 * @returns a negative number when `left` ranks first, a positive one when `right` does.
 */
function compareMemberOwners(left: ISurfaceExport, right: ISurfaceExport): number {
  const leftSegments = left.path.split('.');
  const rightSegments = right.path.split('.');
  const isLeftNamed = leftSegments.at(-1) === left.declaredName;
  const isRightNamed = rightSegments.at(-1) === right.declaredName;
  if (isLeftNamed !== isRightNamed) {
    return isLeftNamed ? -1 : 1;
  }
  const byDepth = leftSegments.length - rightSegments.length;
  return byDepth === 0 ? compareOrdinal(left.path, right.path) : byDepth;
}

/**
 * Lists the export paths that list their declaration's members. Of all the paths that reach one
 * declaration, {@link compareMemberOwners} picks one: the declaration's own name before any alias
 * (`Anthropic` before `default`, `Items` before `Client.ItemsResource`), then the shortest, then the
 * ordinally first. Every other path is an alias whose members would only repeat the same ones, so
 * one real change would read as several. Because the declared name ranks first, adding an alias,
 * however short, never moves the members: it is reported as one added symbol.
 *
 * @param surface - the extracted model.
 * @returns the listing paths.
 */
function listMemberOwners(surface: ISdkSurface): Set<string> {
  const ranked = [...surface.exports].sort(compareMemberOwners);
  const ownerByDeclaration = new Map<string, string>();
  for (const entry of ranked) {
    const identity = identifyDeclaration(entry);
    if (!ownerByDeclaration.has(identity)) {
      ownerByDeclaration.set(identity, entry.path);
    }
  }
  return new Set(ownerByDeclaration.values());
}

/**
 * Lists the paths of every member a caller reaches through its declaration (`Anthropic.NotFoundError`,
 * `Color.Red`), as {@link writeMemberPath} writes them.
 *
 * @param surface - the extracted model.
 * @param owners - the paths that list their members ({@link listMemberOwners}).
 * @returns the paths.
 */
function listStaticPaths(surface: ISdkSurface, owners: ReadonlySet<string>): Set<string> {
  return new Set(
    surface.exports.flatMap((entry) =>
      (owners.has(entry.path) ? entry.members : [])
        .filter(isReachedThroughOwner)
        .map((member) => writeMemberPath(entry.path, member)),
    ),
  );
}

/**
 * Maps the TypeScript surface model to the neutral one. Resource methods are prefixed with the
 * default-exported client's declared name (`Client.messages.create`).
 *
 * @remarks
 * TypeScript keeps values and types apart, so one name can be both: a client class's static member
 * `Anthropic.NotFoundError` beside its namespace's type-only export of the same name. That path is
 * the static member, the value a caller writes; the type's members stay under its `#` paths. A
 * declaration's members are listed only under its {@link listMemberOwners} path.
 *
 * @param surface - the extracted model.
 * @returns the symbols, sorted by ordinal path.
 * @throws SurfaceExtractionException when two symbols share a path any other way.
 */
function toSymbols(surface: ISdkSurface): ISurfaceSymbol[] {
  const client = surface.exports.find((entry) => entry.path === 'default')?.declaredName;
  const owners = listMemberOwners(surface);
  const staticPaths = listStaticPaths(surface, owners);
  const symbols = [
    ...surface.exports.flatMap((entry) => [
      ...(entry.isTypeOnly && staticPaths.has(entry.path) ? [] : [toExportSymbol(entry)]),
      ...(owners.has(entry.path) ? entry.members : []).map((member) =>
        toMemberSymbol({ declaration: identifyDeclaration(entry), path: entry.path }, member),
      ),
    ]),
    ...surface.resourceMethods.map((method) =>
      toCallableSymbol(
        `${client ?? ''}.${method.path}`,
        SurfaceSymbolKind.method,
        method.signatures,
      ),
    ),
  ].sort((left, right) => compareOrdinal(left.path, right.path));
  const repeated = symbols.find((symbol, index) => symbols[index - 1]?.path === symbol.path);
  if (repeated !== undefined) {
    throw new SurfaceExtractionException(`Two public symbols share the path ${repeated.path}.`);
  }
  return symbols;
}

/**
 * Reads the declaration entry an SDK's `package.json` names: `types`, else `typings`. A field that
 * is not a string, or is empty, counts as absent.
 *
 * @param sdkDirectory - the SDK's root directory.
 * @returns the entry's path, or `undefined` when there is no `package.json` or it names none.
 * @throws SurfaceExtractionException when the `package.json` is not valid JSON or not a JSON object.
 */
function readDeclaredEntryPath(sdkDirectory: string): string | undefined {
  const manifestPath = join(sdkDirectory, 'package.json');
  if (!existsSync(manifestPath)) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    throw new SurfaceExtractionException(`${manifestPath} is not valid JSON.`, [manifestPath]);
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new SurfaceExtractionException(`${manifestPath} is not a JSON object.`, [manifestPath]);
  }
  // Every field of a manifest is optional, so any object is one; each field is checked below.
  const manifest: IPackageManifest = parsed;
  const declared = [manifest.types, manifest.typings].find(
    (field) => typeof field === 'string' && field !== '',
  );
  return declared === undefined ? undefined : join(sdkDirectory, declared);
}

/**
 * Finds an SDK's entry module: the declaration entry its `package.json` names, which is what a
 * consumer compiles against, else the first of {@link entryCandidates} that exists. A generated SDK
 * that is not built yet names `dist/index.d.ts`, which does not exist; its source entry is read then.
 *
 * @param sdkDirectory - the SDK's root directory.
 * @returns the entry's path. A named entry that exists wins; a named entry that is missing is
 *   returned only when no candidate exists, so the extractor reports it.
 * @throws SurfaceExtractionException when nothing names an entry and the directory holds none of the
 *   candidates.
 */
function requireEntryPath(sdkDirectory: string): string {
  const declaredPath = readDeclaredEntryPath(sdkDirectory);
  const entryPath =
    [declaredPath, ...entryCandidates.map((candidate) => join(sdkDirectory, candidate))].find(
      (candidate) => candidate !== undefined && existsSync(candidate),
    ) ?? declaredPath;
  if (entryPath === undefined) {
    throw new SurfaceExtractionException(
      `${sdkDirectory} holds no SDK entry: none of ${entryCandidates.join(', ')}.`,
      [sdkDirectory],
    );
  }
  return entryPath;
}

/**
 * Reads a TypeScript SDK's public surface through the compiler API ({@link extractSurface}) and maps
 * it to the neutral model (design §3.1.2).
 *
 * @remarks
 * Every export is a symbol at its export path (`Client`, `Client.Items.Item`), and every member of a
 * class, interface, object type alias or enum one below it (`Message#role`, `Client.constructor`,
 * `Color.Red`), listed once per declaration, under {@link listMemberOwners}' path: an alias
 * (`default`, `Client.ItemsResource`) is a symbol of its own, but its members are not repeated. The
 * default-exported client's resource methods are methods at `Client.messages.create`. A merged
 * declaration takes one kind, namespace last. A callable's type text is its overloads' text, and its
 * parameters are `positional`, a rest parameter `rest`.
 */
export class TypeScriptSurfaceReader implements ISurfaceReader {
  readonly target = 'typescript';

  readonly baselineTests: IBaselineTestLayout = typescriptBaselineTests;

  /**
   * Reads the public surface of the SDK in one directory.
   *
   * @param sdkDirectory - the absolute path of the SDK's root directory.
   * @returns the surface, its symbols sorted by ordinal path.
   * @throws SurfaceExtractionException (as a rejection) when the entry is missing or does not
   *   resolve, or two symbols share a path.
   */
  async read(sdkDirectory: string): Promise<IPublicSurface> {
    const surface = await new Promise<IPublicSurface>((resolve) => {
      const extracted = extractSurface(requireEntryPath(sdkDirectory));
      resolve({ target: this.target, symbols: toSymbols(extracted) });
    });
    return applySurfacePositions(surface, sdkDirectory);
  }

  /**
   * Reads `tsc --noEmit --pretty false` output into the errors that name a test file.
   *
   * @param output - what `tsc` printed.
   * @returns the failures, in the order printed.
   */
  parseCheckFailures(output: string): IBaselineTestFailure[] {
    return parseTscCheckFailures(output);
  }
}
