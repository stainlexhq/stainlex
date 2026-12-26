import type { ShapeEvidence } from '../enums/shape-evidence.enum.js';
import type { UnwritableShapeKind } from '../enums/unwritable-shape-kind.enum.js';

/**
 * One row of a target's refusal registry: a kind of shape the target cannot write yet, in the
 * user's words and the maintainer's (design v1 §5.2, §6.2, task 1312).
 *
 * @remarks
 * Every `Unsupported/NotYetWritten` a target raises is built from one row (`toRowShape`), so the
 * user phrase, the owner and the evidence of a refusal are declared once per row, not once per call
 * site. The shape lanes lift a row when they write its shape, and the support matrix (task 1370)
 * renders the rows.
 */
export interface IUnwritableShapeRow {
  /** What kind of shape it is. */
  kind: UnwritableShapeKind;
  /**
   * Why the shape cannot be written, in the user's words, with no owner, phase or evidence ref, for
   * example `integer path parameters are not supported`; it completes "The python SDK cannot include
   * `pets.retrieve` yet: …".
   */
  userPhrase: string;
  /** The internal reason, as the maintainer names the rule, for example `positional, and no string path parameter`. */
  reason: string;
  /** The feature and milestone or phase that write it, for example `F22 (M5)`. */
  owner: string;
  /** What the pinned Stainless SDKs show of it. */
  evidence: ShapeEvidence;
  /**
   * Whether the target leaves the shape out with a Warning and is still written, as Stainless does, instead of being
   * stopped by it. Absent for a shape that stops the target.
   */
  isLeftOutWithWarning?: boolean;
}
