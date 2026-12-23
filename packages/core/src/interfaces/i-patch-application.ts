import type { IAppliedPatch } from './i-applied-patch.js';

/**
 * The result of applying a file's patches to its text: the text and the patches that changed it.
 */
export interface IPatchApplication {
  /** The patched text. */
  text: string;
  /** The patches whose application changed the text, in the order they were applied. */
  appliedPatches: readonly IAppliedPatch[];
}
