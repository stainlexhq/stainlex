import {
  type BreakingClassifierService,
  CompatibilityVerdict,
  describeSurfaceChange,
  type IBreakingClassification,
  type IChangeSurfaces,
  type IClassifiedSurfaceChange,
  type IPublicSurface,
  type ISurfaceChange,
  type ISurfaceSymbol,
  SurfaceChangeKind,
  SurfaceSymbolKind,
} from '@stainlex/surface';

import { AcceptedDriftKind } from '../enums/accepted-drift-kind.enum.js';
import type { IAcceptedSurfaceChange } from '../interfaces/i-accepted-surface-change.js';
import type { ISendingTypeCheck } from '../interfaces/i-sending-type-check.js';
import type { ISurfaceDriftJudgement } from '../interfaces/i-surface-drift-judgement.js';
import { rewriteSymbolTypes } from './accepted-drift-symbol-text.js';
import { namesOnlySendingForms } from './accepted-sending-type.js';

/** The targets whose own forms D279 names, as the surface readers name them. */
const typescriptTarget = 'typescript';
const pythonTarget = 'python';

/** `requestID` on an error class of the SDK. */
const errorRequestIdSuffix = 'Error#requestID';

/** The promise classes every TypeScript SDK ships; a page's inherits the other's members. */
const promiseClassPattern = /(?:^|\.)(?:APIPromise|PagePromise)$/;

/** What the promise's value is wrapped in since it carries the request's ID. */
const requestIdWrapperPattern = /\bWithRequestID<([\w$]+)>/g;

/** The field that `withResponse()` gives beside the value and the response. */
const requestIdField = 'request_id: null | string | undefined; ';

/** The constructor of a stream class that every Python SDK ships. */
const streamConstructorPattern = /(?:^|\.)(?:Async)?Stream\.constructor$/;

/** The argument that the SDK passes to a stream class since the newer runtime. */
const streamOptionsParameter = 'options';

/** The kinds of symbol a caller calls. */
const callableKinds: readonly SurfaceSymbolKind[] = [
  SurfaceSymbolKind.function,
  SurfaceSymbolKind.method,
];

/**
 * Judges which differences between G0's and T1's public surface `adopt` accepts (F46; the owner's
 * rulings D277 and D279).
 *
 * @remarks
 * - **One judge.** What breaks a caller is for the target's compatibility rules to say, the ones
 *   `diff --breaking` and the release use. What they judge additive or neutral is accepted.
 * - **Four rare kinds (D279)** are accepted though they can break code. Each is recognised by what
 *   it is, never by a count, an SDK's name or a list of symbols: the accepted form is read as the old
 *   one, and the same rules must then find nothing breaking. So a row that holds one of these forms
 *   and another break is refused.
 * - **Everything else is refused**, and when in doubt a row is.
 */
export class AcceptedDriftService {
  /**
   * @param breakingClassifierService - diffs two surfaces and judges each change by its target's rules.
   */
  constructor(private readonly breakingClassifierService: BreakingClassifierService) {}

  /**
   * Parts the differences between two surfaces into accepted and refused ones.
   *
   * @param base - G0's surface.
   * @param head - T1's surface.
   * @returns both lists, in ordinal path order.
   * @throws SurfaceClassificationException when the target has no compatibility rules.
   */
  judge(base: IPublicSurface, head: IPublicSurface): ISurfaceDriftJudgement {
    const classification = this.breakingClassifierService.classify(base, head);
    const accepted: IAcceptedSurfaceChange[] = [];
    const refused: ISurfaceChange[] = [];
    for (const classified of classification.changes) {
      const acceptedChange = this.accept(classified, classification, { base, head });
      if (acceptedChange === null) {
        refused.push(classified.change);
      } else {
        accepted.push(acceptedChange);
      }
    }
    return { accepted, refused };
  }

  /**
   * Accepts one change, when it is of an accepted kind.
   *
   * @param classified - the change and its verdict.
   * @param classification - every change, for a settings type's added fields.
   * @param surfaces - the two surfaces.
   * @returns the accepted change, or `null`.
   */
  private accept(
    { change, verdict }: IClassifiedSurfaceChange,
    classification: IBreakingClassification,
    surfaces: IChangeSurfaces,
  ): IAcceptedSurfaceChange | null {
    const check: ISendingTypeCheck = {
      surfaces,
      isBreaking: (candidate) => this.isBreaking(candidate, surfaces),
      seenNames: new Set(),
      omittedFields: [],
    };
    const isCompatible = verdict !== CompatibilityVerdict.breaking;
    const kind =
      this.resolveRareKind(change, isCompatible, check) ??
      (isCompatible || addsOnlyOptionalFields(change, classification)
        ? resolveCompatibleKind(change)
        : null);
    if (kind === null) {
      return null;
    }
    const omitted =
      check.omittedFields.length === 0
        ? ''
        : `, which leaves out ${[...check.omittedFields].sort().join(', ')}`;
    return { kind, path: change.path, description: `${describeSurfaceChange(change)}${omitted}` };
  }

  /**
   * Resolves which of D279's four kinds a change is.
   *
   * @param change - the change.
   * @param isCompatible - whether the rules judge it no break.
   * @param check - the surfaces and the rules, for a sending type.
   * @returns the kind, or `null` for none of them.
   */
  private resolveRareKind(
    change: ISurfaceChange,
    isCompatible: boolean,
    check: ISendingTypeCheck,
  ): AcceptedDriftKind | null {
    if (isCompatible) {
      return resolveRareAddition(change, check.surfaces.head);
    }
    const isTypescriptChange =
      check.surfaces.base.target === typescriptTarget && change.kind === SurfaceChangeKind.changed;
    return isTypescriptChange && change.base !== null && change.head !== null
      ? this.resolveRareChange(change.base, change.head, check)
      : null;
  }

  /**
   * Resolves which of D279's kinds a breaking TypeScript change is.
   *
   * @param base - G0's symbol.
   * @param head - T1's symbol.
   * @param check - the surfaces and the rules.
   * @returns the kind, or `null` for none of them.
   */
  private resolveRareChange(
    base: ISurfaceSymbol,
    head: ISurfaceSymbol,
    check: ISendingTypeCheck,
  ): AcceptedDriftKind | null {
    if (promiseClassPattern.test(head.owner?.path ?? head.path)) {
      const change = {
        kind: SurfaceChangeKind.changed,
        path: head.path,
        renamedFrom: null,
        base,
        head: rewriteSymbolTypes(head, dropRequestId),
      };
      return check.isBreaking(change) ? null : AcceptedDriftKind.promiseRequestId;
    }
    return namesOnlySendingForms(base, head, check) ? AcceptedDriftKind.sendingType : null;
  }

  /**
   * Says whether a change can break a caller.
   *
   * @param change - the change.
   * @param surfaces - the two surfaces.
   * @returns whether the target's rules judge it breaking.
   */
  private isBreaking(change: ISurfaceChange, surfaces: IChangeSurfaces): boolean {
    return this.breakingClassifierService.judge(change, surfaces) === CompatibilityVerdict.breaking;
  }
}

/**
 * Resolves which of D279's kinds a change is that breaks no call, but can break code that builds or
 * extends the SDK's own classes.
 *
 * @param change - a change the rules judge no break.
 * @param head - T1's surface.
 * @returns the kind, or `null` for none of them.
 */
function resolveRareAddition(
  change: ISurfaceChange,
  head: IPublicSurface,
): AcceptedDriftKind | null {
  if (head.target === pythonTarget && addsStreamOptions(change)) {
    return AcceptedDriftKind.streamOptions;
  }
  return head.target === typescriptTarget && addsErrorRequestId(change, head)
    ? AcceptedDriftKind.errorRequestId
    : null;
}

/**
 * Says whether a change gives an error class of the SDK its `requestID`.
 *
 * @param change - a change.
 * @param head - T1's surface.
 * @returns whether it does; `false` for a model of the API that happens to have such a name.
 */
function addsErrorRequestId(
  { kind, path, head: added }: ISurfaceChange,
  head: IPublicSurface,
): boolean {
  return (
    kind === SurfaceChangeKind.added &&
    path.endsWith(errorRequestIdSuffix) &&
    head.symbols.some(
      (symbol) => symbol.path === added?.owner?.path && symbol.kind === SurfaceSymbolKind.class,
    )
  );
}

/**
 * Reads a promise's type text as it was before its value carried the request's ID.
 *
 * @param text - T1's type text.
 * @returns the text without the wrapper and the field.
 */
function dropRequestId(text: string): string {
  return text.replaceAll(requestIdWrapperPattern, '$1').replaceAll(requestIdField, '');
}

/**
 * Says whether a change gives the constructor of a Python stream class its `options`.
 *
 * @param change - a change.
 * @returns whether it does.
 */
function addsStreamOptions({ path, base, head }: ISurfaceChange): boolean {
  const hasOptions = (symbol: ISurfaceSymbol | null): boolean =>
    symbol?.parameters.some(({ name }) => name === streamOptionsParameter) ?? false;
  return streamConstructorPattern.test(path) && !hasOptions(base) && hasOptions(head);
}

/**
 * Says whether an object type's text changed only by optional fields that are new. Such a type is one
 * change for its text beside one for each field; the rules judge the text as a whole.
 *
 * @param change - the change.
 * @param classification - every change with its verdict.
 * @returns whether the text without the new optional fields is G0's.
 */
function addsOnlyOptionalFields(
  { kind, path, base, head }: ISurfaceChange,
  classification: IBreakingClassification,
): boolean {
  const isTypeAlias =
    kind === SurfaceChangeKind.changed &&
    base?.kind === SurfaceSymbolKind.typeAlias &&
    head?.kind === SurfaceSymbolKind.typeAlias;
  if (!isTypeAlias) {
    return false;
  }
  const textWithoutNewFields = classification.changes
    .filter(
      ({ change, verdict }) =>
        change.kind === SurfaceChangeKind.added &&
        change.head?.owner?.path === path &&
        change.head.isOptional &&
        verdict !== CompatibilityVerdict.breaking,
    )
    .reduce((text, { change }) => {
      const field = `${change.path.slice(path.length + 1)}?: ${change.head?.typeText ?? ''}`;
      return text.replace(`{ ${field}; `, '{ ').replace(`; ${field}`, '');
    }, head.typeText);
  return textWithoutNewFields === base.typeText && base.isNullable === head.isNullable;
}

/**
 * Resolves the kind of a change that breaks no code.
 *
 * @param change - the change.
 * @returns the kind.
 */
function resolveCompatibleKind({ kind, head }: ISurfaceChange): AcceptedDriftKind {
  if (kind === SurfaceChangeKind.added) {
    return AcceptedDriftKind.addition;
  }
  const takesMore =
    head !== null &&
    kind === SurfaceChangeKind.changed &&
    (callableKinds.includes(head.kind) || head.typeText.startsWith('{ '));
  return takesMore ? AcceptedDriftKind.optionalArgument : AcceptedDriftKind.compatible;
}
