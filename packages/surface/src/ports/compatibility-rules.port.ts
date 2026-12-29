import type { CompatibilityVerdict } from '../enums/compatibility-verdict.enum.js';
import type { IChangeSurfaces } from '../interfaces/i-change-surfaces.js';
import type { ISurfaceChange } from '../interfaces/i-surface-change.js';

/**
 * One target's judgement of what a neutral surface change means for the SDK's existing callers
 * (design §3.1.3).
 *
 * @remarks
 * The surface diff is the same for every target; what a change costs a caller is not. A renamed
 * TypeScript parameter is invisible, a renamed Python keyword parameter breaks every call that names
 * it. There is one adapter per target.
 */
export interface ICompatibilityRules {
  /** The target these rules judge, matching {@link IPublicSurface.target}. */
  readonly target: string;
  /**
   * Judges one change.
   *
   * @param change - a change of this target's surfaces.
   * @param surfaces - the two surfaces the change was found between, for a rule that needs more than
   *   the changed symbol (Go: whether an interface is sealed; TypeScript and Python: whether an added
   *   property is a resource).
   * @returns what the change means for existing callers.
   */
  judge(change: ISurfaceChange, surfaces: IChangeSurfaces): CompatibilityVerdict;
}
