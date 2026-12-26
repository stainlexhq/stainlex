import type { ICliStructureDifference } from './i-cli-structure-difference.js';

/** A Stainless-generated CLI the structure is compared with. */
export interface ICliStructurePin {
  /** Its letter in the M10 design (C, L or S). */
  readonly letter: string;
  /** Its directory under `test/reference/`. */
  readonly name: string;
  /** Its explained differences: every one there is, and no other. */
  readonly differences: readonly ICliStructureDifference[];
}
