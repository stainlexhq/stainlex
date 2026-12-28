import { ModelWireUse } from '@stainlex/sdk-model';

import { CompatibilityVerdict } from '../enums/compatibility-verdict.enum.js';
import { ParameterPassing } from '../enums/parameter-passing.enum.js';
import { SurfaceChangeKind } from '../enums/surface-change-kind.enum.js';
import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import type { IChangeSurfaces } from '../interfaces/i-change-surfaces.js';
import type { IPublicSurface } from '../interfaces/i-public-surface.js';
import type { ISurfaceChange } from '../interfaces/i-surface-change.js';
import type { ISurfaceParameter } from '../interfaces/i-surface-parameter.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';
import type { ICompatibilityRules } from '../ports/compatibility-rules.port.js';
import { takeWorst } from './compatibility-verdicts.js';
import { listUnionMembers } from './typescript-type-text.js';
import {
  judgeAddedSymbol,
  judgeAlternatives,
  judgeWideningFlag,
  resolveChangePosition,
} from './position-policy.js';

/**
 * Judges a type text change by its union members, at a position.
 *
 * @param before - the base's type text.
 * @param after - the head's.
 * @param position - where the type sits.
 * @returns the policy's verdict on the members added and removed.
 */
function judgeTypeText(
  before: string,
  after: string,
  position: ModelWireUse,
): CompatibilityVerdict {
  return before === after
    ? CompatibilityVerdict.neutral
    : judgeAlternatives(listUnionMembers(before), listUnionMembers(after), position);
}

/**
 * Judges a flag that makes a symbol less reachable when set (type-only, protected).
 *
 * @param before - the flag in the base.
 * @param after - the flag in the head.
 * @returns `breaking` when the head sets it, `additive` when the head clears it, else `neutral`.
 */
function judgeRestriction(before: boolean, after: boolean): CompatibilityVerdict {
  if (before === after) {
    return CompatibilityVerdict.neutral;
  }
  return after ? CompatibilityVerdict.breaking : CompatibilityVerdict.additive;
}

/**
 * Judges one parameter present on both sides. A TypeScript parameter is passed by position, so its
 * name is not surface and a rename is `neutral`.
 *
 * @param before - the base's parameter.
 * @param after - the head's parameter at the same position.
 * @returns `breaking` for another passing; else the policy's verdict on its type and its optional
 *   flag at the request position (a parameter is what a caller sends): a widened type or a required
 *   parameter made optional is `additive`, a narrowed or other type or an optional one made required
 *   `breaking`.
 */
function judgeParameter(before: ISurfaceParameter, after: ISurfaceParameter): CompatibilityVerdict {
  if (before.passing !== after.passing) {
    return CompatibilityVerdict.breaking;
  }
  return takeWorst([
    judgeTypeText(before.typeText, after.typeText, ModelWireUse.request),
    judgeWideningFlag(before.isOptional, after.isOptional, ModelWireUse.request),
  ]);
}

/**
 * Judges a parameter the head added after the base's last one: a caller that omits it still compiles
 * only when it is optional or a rest parameter.
 *
 * @param added - the added parameter.
 * @returns `additive` for an optional or rest parameter, else `breaking`.
 */
function judgeAddedParameter(added: ISurfaceParameter): CompatibilityVerdict {
  const isOmittable = added.isOptional || added.passing === ParameterPassing.rest;
  return isOmittable ? CompatibilityVerdict.additive : CompatibilityVerdict.breaking;
}

/**
 * Judges a callable with one signature on each side, parameter by position: a parameter the head no
 * longer has is `breaking`; its return type is judged at the response position.
 *
 * @param before - the base's callable.
 * @param after - the head's.
 * @returns the worst verdict of the return type, the shared positions and the added parameters.
 */
function judgeSignature(before: ISurfaceSymbol, after: ISurfaceSymbol): CompatibilityVerdict {
  const shared = Math.min(before.parameters.length, after.parameters.length);
  return takeWorst([
    judgeTypeText(before.returnTypeText ?? '', after.returnTypeText ?? '', ModelWireUse.response),
    before.parameters.length > shared
      ? CompatibilityVerdict.breaking
      : CompatibilityVerdict.neutral,
    ...before.parameters
      .slice(0, shared)
      .map((parameter, index) => judgeParameter(parameter, after.parameters[index] ?? parameter)),
    ...after.parameters.slice(shared).map(judgeAddedParameter),
  ]);
}

/**
 * Judges a change of a symbol's type: a callable with one signature on each side is judged parameter
 * by parameter, anything else by its type text's union members and its nullable flag at the
 * symbol's position.
 *
 * @param before - the base's symbol.
 * @param after - the head's.
 * @param position - where the symbol sits.
 * @returns the verdict.
 */
function judgeType(
  before: ISurfaceSymbol,
  after: ISurfaceSymbol,
  position: ModelWireUse,
): CompatibilityVerdict {
  if (before.returnTypeText !== null && after.returnTypeText !== null) {
    return judgeSignature(before, after);
  }
  return takeWorst([
    judgeTypeText(before.typeText, after.typeText, position),
    judgeWideningFlag(before.isNullable, after.isNullable, position),
  ]);
}

/**
 * Judges a symbol present on both sides at one path.
 *
 * @param before - the base's symbol.
 * @param after - the head's.
 * @param position - where the symbol sits.
 * @returns `breaking` for another kind, else the worst of the policy's verdict on its optional flag,
 *   {@link judgeRestriction} on the type-only and protected flags and {@link judgeType}; `neutral`
 *   when only parameter names differ.
 */
function judgeChanged(
  before: ISurfaceSymbol,
  after: ISurfaceSymbol,
  position: ModelWireUse,
): CompatibilityVerdict {
  if (before.kind !== after.kind) {
    return CompatibilityVerdict.breaking;
  }
  return takeWorst([
    judgeWideningFlag(before.isOptional, after.isOptional, position),
    judgeRestriction(before.isTypeOnly, after.isTypeOnly),
    judgeRestriction(before.isProtected, after.isProtected),
    judgeType(before, after, position),
  ]);
}

/**
 * Judges a symbol the head added. A new member of a class (a resource on the client or on another
 * resource) is `additive`: the writer declares every data type as an interface or a type alias, so
 * the SDK creates a class's instances and no caller has to supply the member.
 *
 * @param added - the added symbol.
 * @param classPaths - the paths of the head's classes.
 * @param position - where the symbol sits.
 * @returns `additive` for a member of a class, else the policy's verdict.
 */
function judgeAdded(
  added: ISurfaceSymbol | null,
  classPaths: ReadonlySet<string>,
  position: ModelWireUse,
): CompatibilityVerdict {
  const ownerPath = added?.owner?.path;
  const isClassMember = ownerPath !== undefined && classPaths.has(ownerPath);
  return isClassMember ? CompatibilityVerdict.additive : judgeAddedSymbol(added, position);
}

/**
 * The compatibility rules of the TypeScript target (F41, design section 3.1.3). Callers pass
 * arguments by position, and a compile check of their old code is what Stainless calls breaking.
 *
 * @remarks
 * Language facts only (design 3 §10.2): a type's values are its top-level union members, a parameter
 * is passed by position, and the type-only and protected flags restrict a name. What a widened,
 * narrowed, newly required or newly nullable value costs is the shared position policy's
 * (`position-policy.ts`), judged at the symbol's position, a parameter's at `request` and a return
 * type's at `response`.
 * - `added` is the policy's (a required property of an existing type breaks a request, not a
 *   response; the diff folds a new type's members into its one change), except that a new member of
 *   a class, such as a resource, is `additive` ({@link judgeAdded}); an `ownerMoved` is `neutral`,
 *   since a name that only moves its member listing keeps every member reachable; `removed` and
 *   `renamed` are `breaking`.
 * - `changed` is `breaking` for another kind, a type-only or protected flag set, a parameter dropped
 *   or passed another way, or a type whose members were both added and removed. It is `additive`
 *   for a new optional or rest parameter, or a flag cleared, and `neutral` for a renamed parameter.
 *   The optional and nullable flags and the union members follow the policy.
 *
 * A symbol with no recorded position (an SDK with no sidecar, a runtime class) is judged as `both`:
 * the stricter verdict, as ON-29 leaned before positions were recorded.
 */
export class TypeScriptCompatibilityRules implements ICompatibilityRules {
  readonly target = 'typescript';

  /** The paths of a head surface's classes, listed once for all its changes. */
  private readonly classPathsByHead = new WeakMap<IPublicSurface, ReadonlySet<string>>();

  /**
   * Judges one change.
   *
   * @param change - a change of two TypeScript surfaces.
   * @param surfaces - the surfaces it was found between; the head's tells whether an added member
   *   belongs to a class.
   * @returns what the change means for existing callers.
   */
  judge(change: ISurfaceChange, surfaces: IChangeSurfaces): CompatibilityVerdict {
    const position = resolveChangePosition(change);
    if (change.kind === SurfaceChangeKind.added) {
      return judgeAdded(change.head, this.listClassPaths(surfaces.head), position);
    }
    if (change.kind === SurfaceChangeKind.ownerMoved) {
      return CompatibilityVerdict.neutral;
    }
    if (change.kind === SurfaceChangeKind.changed && change.base !== null && change.head !== null) {
      return judgeChanged(change.base, change.head, position);
    }
    return CompatibilityVerdict.breaking;
  }

  /** Lists the paths of a head surface's classes. */
  private listClassPaths(head: IPublicSurface): ReadonlySet<string> {
    const classPaths =
      this.classPathsByHead.get(head) ??
      new Set(
        head.symbols.filter(({ kind }) => kind === SurfaceSymbolKind.class).map(({ path }) => path),
      );
    this.classPathsByHead.set(head, classPaths);
    return classPaths;
  }
}
