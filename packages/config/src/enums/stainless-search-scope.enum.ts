/**
 * Where the scan looks for a Stainless config-repo file (M19 design appendix §5.1).
 */
export enum StainlessSearchScope {
  /** Only the start directory itself: configs are never inherited from a parent directory. */
  startDirectory = 'startDirectory',
  /** The start directory and each parent, up to the first holding `.git`: workspace files. */
  walkingUp = 'walkingUp',
}
