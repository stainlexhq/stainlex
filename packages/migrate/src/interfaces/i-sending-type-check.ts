import type { IChangeSurfaces, ISurfaceChange } from '@stainlex/surface';

/**
 * What the check of a type's form for sending reads and what it has found so far.
 */
export interface ISendingTypeCheck {
  /** G0's and T1's surfaces. */
  surfaces: IChangeSurfaces;
  /**
   * Says whether a change can break a caller, by the target's own compatibility rules.
   *
   * @param change - the change.
   * @returns whether they judge it breaking.
   */
  isBreaking(change: ISurfaceChange): boolean;
  /** The sending types already looked at, which ends a type that names itself. */
  seenNames: Set<string>;
  /** Each field that a sending type leaves out, as `FooParam#field`. */
  omittedFields: string[];
}
