import type { ModelWireUse } from '@stainlex/sdk-model';

import { CompatibilityVerdict } from '../enums/compatibility-verdict.enum.js';
import { SurfaceChangeKind } from '../enums/surface-change-kind.enum.js';
import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import type { IChangeSurfaces } from '../interfaces/i-change-surfaces.js';
import type { IPublicSurface } from '../interfaces/i-public-surface.js';
import type { ISurfaceChange } from '../interfaces/i-surface-change.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';
import type { ICompatibilityRules } from '../ports/compatibility-rules.port.js';
import { takeWorst } from './compatibility-verdicts.js';
import { judgeAddedSymbol, judgeWideningFlag, resolveChangePosition } from './position-policy.js';
import { judgeOverloads } from './python-signature-judge.js';
import { listSignatureTexts } from './python-signature-text.js';
import { judgeTypeText } from './python-type-text.js';

const callableKinds: readonly SurfaceSymbolKind[] = [
  SurfaceSymbolKind.function,
  SurfaceSymbolKind.method,
];

/**
 * Judges a change of a symbol's type. A callable is judged from its signature text, never from
 * `parameters`: a keyword-only or positional-only change shows only as the `*` and `/` markers there.
 *
 * @param before - the base's symbol.
 * @param after - the head's.
 * @param position - where a non-callable sits; a callable's parameters are judged at `request` and
 *   its return type at `response`.
 * @returns the verdict.
 */
function judgeType(
  before: ISurfaceSymbol,
  after: ISurfaceSymbol,
  position: ModelWireUse,
): CompatibilityVerdict {
  if (!callableKinds.includes(before.kind)) {
    return takeWorst([
      judgeTypeText(before.typeText, after.typeText, position),
      judgeWideningFlag(before.isNullable, after.isNullable, position),
    ]);
  }
  return before.typeText === after.typeText
    ? CompatibilityVerdict.neutral
    : judgeOverloads(
        listSignatureTexts(before.typeText, before.returnTypeText === null),
        listSignatureTexts(after.typeText, after.returnTypeText === null),
      );
}

/**
 * Judges a symbol present on both sides at one path.
 *
 * @param before - the base's symbol.
 * @param after - the head's.
 * @param position - where the symbol sits.
 * @returns `breaking` for another kind, else the worst of the policy's verdict on its optional flag
 *   and the verdict of its type.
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
    judgeType(before, after, position),
  ]);
}

/**
 * Judges a symbol the head added. A property that holds a resource is `additive`, since the client
 * creates it and no caller has to supply it. A Python class can also be data a caller builds (a
 * `TypedDict`), so the resource is known by the methods the head lists below the property:
 * `Library#reviews` holds one when there is a `Library.reviews.list`.
 *
 * @param added - the added symbol.
 * @param resourcePaths - every path that has a method of the head below it.
 * @param position - where the symbol sits.
 * @returns `additive` for a property that holds a resource, else the policy's verdict.
 */
function judgeAdded(
  added: ISurfaceSymbol | null,
  resourcePaths: ReadonlySet<string>,
  position: ModelWireUse,
): CompatibilityVerdict {
  const isResource =
    added?.kind === SurfaceSymbolKind.property && resourcePaths.has(added.path.replace('#', '.'));
  return isResource ? CompatibilityVerdict.additive : judgeAddedSymbol(added, position);
}

/**
 * The compatibility rules of the Python target (F41, design section 3.1.3). A Python caller passes
 * arguments by position or by keyword, so a keyword parameter's name is surface and a positional-only
 * parameter's is not.
 *
 * @remarks
 * Language facts only (design 3 §10.2): a `Literal`'s values are alternatives one by one, a callable
 * is judged from its signature text, and a keyword parameter's name is surface. What a widened,
 * narrowed, newly required or newly nullable value costs is the shared position policy's
 * (`position-policy.ts`), at the symbol's position; a symbol with no recorded position is `both`.
 * - `added` is the policy's (a required property of an existing type breaks a request, not a
 *   response; the diff folds a new type's members into its one change), except that a new resource
 *   is `additive` ({@link judgeAdded}); `ownerMoved` is `neutral`; `removed` and `renamed` are `breaking`.
 * - `changed` is `breaking` for another kind; otherwise the policy judges its `isOptional` and
 *   `isNullable` flags and its type's alternatives (a `Literal` value added widens, one removed
 *   narrows).
 * - A callable is judged from its signature text. A renamed keyword, a parameter removed, a new
 *   required parameter, a parameter moved, made keyword-only (`*`) or positional-only (`/`), another
 *   return type, or `async` flipped is `breaking`. A new parameter with a default, `*args` or
 *   `**kwargs`, or a parameter made standard, is `additive`; a renamed positional-only parameter is
 *   `neutral`.
 * - An overloaded callable keeps `returnTypeText` null and its overloads in `typeText`. A removed
 *   overload, or the same ones reordered, is `breaking`; an added one is `additive`.
 *
 * The reader sets `isTypeOnly` and `isProtected` to `false`, so the rules do not read them.
 */
export class PythonCompatibilityRules implements ICompatibilityRules {
  readonly target = 'python';

  /** The paths of a head surface that have a method below them, listed once for all its changes. */
  private readonly resourcePathsByHead = new WeakMap<IPublicSurface, ReadonlySet<string>>();

  /**
   * Judges one change.
   *
   * @param change - a change of two Python surfaces.
   * @param surfaces - the surfaces it was found between; the head's tells whether an added property
   *   holds a resource.
   * @returns what the change means for existing callers.
   */
  judge(change: ISurfaceChange, surfaces: IChangeSurfaces): CompatibilityVerdict {
    const position = resolveChangePosition(change);
    if (change.kind === SurfaceChangeKind.added) {
      return judgeAdded(change.head, this.listResourcePaths(surfaces.head), position);
    }
    if (change.kind === SurfaceChangeKind.ownerMoved) {
      return CompatibilityVerdict.neutral;
    }
    if (change.kind === SurfaceChangeKind.changed && change.base !== null && change.head !== null) {
      return judgeChanged(change.base, change.head, position);
    }
    return CompatibilityVerdict.breaking;
  }

  /** Lists every path of a head surface that has a method below it. */
  private listResourcePaths(head: IPublicSurface): ReadonlySet<string> {
    const listed = this.resourcePathsByHead.get(head);
    if (listed !== undefined) {
      return listed;
    }
    const resourcePaths = new Set<string>();
    for (const { path, kind } of head.symbols) {
      for (
        let end = kind === SurfaceSymbolKind.method ? path.lastIndexOf('.') : -1;
        end > 0;
        end = path.lastIndexOf('.', end - 1)
      ) {
        resourcePaths.add(path.slice(0, end));
      }
    }
    this.resourcePathsByHead.set(head, resourcePaths);
    return resourcePaths;
  }
}
