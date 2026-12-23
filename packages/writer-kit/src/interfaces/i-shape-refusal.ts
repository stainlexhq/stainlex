import type { IUnwritableShapeRow } from './i-unwritable-shape-row.js';

/**
 * One reason a target refuses a subject: the registry row it comes from, and the specific reason
 * the shape's description names (task 1312).
 */
export interface IShapeRefusal {
  /** The registry row. */
  row: IUnwritableShapeRow;
  /**
   * What is refused, completing "<subject>: <reason>" in the shape's description, when it names
   * more than the row's own reason, such as the parameter it is about; the row's reason otherwise.
   */
  reason?: string;
  /** What the user's message names after the row's phrase (`IUnwritableShapeOrigin.userDetail`). */
  userDetail?: string;
}
