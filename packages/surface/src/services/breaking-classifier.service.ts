import { CompatibilityVerdict } from '../enums/compatibility-verdict.enum.js';
import { SurfaceClassificationException } from '../exceptions/surface-classification.exception.js';
import type { IBreakingClassification } from '../interfaces/i-breaking-classification.js';
import type { IChangeSurfaces } from '../interfaces/i-change-surfaces.js';
import type { IPublicSurface } from '../interfaces/i-public-surface.js';
import type { ISurfaceChange } from '../interfaces/i-surface-change.js';
import type { ICompatibilityRules } from '../ports/compatibility-rules.port.js';
import type { SurfaceDiffService } from './surface-diff.service.js';

/**
 * Classifies the changes between two surfaces of one target as breaking, additive or neutral
 * (design §3.1.3): the generic surface diff, each change judged by that target's rules.
 */
export class BreakingClassifierService {
  /**
   * @param diffService - diffs the two surfaces.
   * @param rules - the compatibility rules of every target that can be classified.
   */
  constructor(
    private readonly diffService: SurfaceDiffService,
    private readonly rules: readonly ICompatibilityRules[],
  ) {}

  /**
   * Classifies a head surface against a base surface.
   *
   * @param base - the surface before the change.
   * @param head - the surface after it.
   * @returns every change with its verdict, and whether any is breaking.
   * @throws SurfaceClassificationException when the two surfaces are of different targets, or no
   *   rules are registered for their target.
   */
  classify(base: IPublicSurface, head: IPublicSurface): IBreakingClassification {
    if (base.target !== head.target) {
      throw new SurfaceClassificationException(
        `Cannot classify a ${base.target} surface against a ${head.target} one.`,
      );
    }
    const targetRules = this.requireRules(base.target);
    const changes = this.diffService
      .diff(base, head)
      .map((change) => ({ change, verdict: targetRules.judge(change, { base, head }) }));
    return {
      changes,
      isBreaking: changes.some(({ verdict }) => verdict === CompatibilityVerdict.breaking),
    };
  }

  /**
   * Judges one change with the rules {@link classify} uses, for a caller that reads a change another
   * way than the diff wrote it (`adopt`'s accepted kinds, D279).
   *
   * @param change - the change.
   * @param surfaces - the two surfaces it is between.
   * @returns what the change means for existing callers.
   * @throws SurfaceClassificationException when no rules are registered for the surfaces' target.
   */
  judge(change: ISurfaceChange, surfaces: IChangeSurfaces): CompatibilityVerdict {
    return this.requireRules(surfaces.base.target).judge(change, surfaces);
  }

  /**
   * Finds a target's rules.
   *
   * @param target - the target.
   * @returns its rules.
   * @throws SurfaceClassificationException when none are registered.
   */
  private requireRules(target: string): ICompatibilityRules {
    const targetRules = this.rules.find((candidate) => candidate.target === target);
    if (targetRules === undefined) {
      throw new SurfaceClassificationException(
        `No compatibility rules are registered for the ${target} target.`,
      );
    }
    return targetRules;
  }
}
