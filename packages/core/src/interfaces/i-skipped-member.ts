import type { IUnwritableShape } from '@stainlex/writer-kit';

import type { ShapeMemberKind } from '../enums/shape-member-kind.enum.js';
import type { IShapeMember } from './i-shape-member.js';

/**
 * One method or model `build --skip-unsupported` left out of a target's SDK, with why (design v1
 * §4.4, H-7 (a)): one `Unsupported/Skipped` Warning each, and one `skipped` entry in
 * `--format json`.
 */
export interface ISkippedMember extends IShapeMember {
  /** A method or a model; a pagination scheme is never listed, its methods are. */
  kind: ShapeMemberKind.method | ShapeMemberKind.model;
  /** The target whose SDK leaves it out, for example `python`. */
  target: string;
  /**
   * Why, in the user's words, as one clause that ends the Warning's first sentence: the refusal's
   * phrase with `yet` (`integer path parameters are not supported yet`), or what it uses that is
   * skipped (`it uses `Pet`, which is skipped`).
   */
  reason: string;
  /**
   * Whether `lint --fix` adds the target to its `skip` list: it was refused itself, and the config
   * declares it, so its `Unsupported/NotYetWritten` carries the patch.
   */
  isPatchable: boolean;
  /**
   * The refusal that skipped it, whose owner and internal reason go to the Warning's `detail`;
   * absent for a member skipped because it uses a skipped model.
   */
  refusal?: IUnwritableShape;
}
