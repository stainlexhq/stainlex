/**
 * What a walk of the bound operations has reached so far (`listOperationModelNames`): the declared
 * models it met, and the local references it has still to follow.
 */
export interface IOperationReach {
  /** The reached models' type names. */
  names: Set<string>;
  /** The local `$ref`s queued to follow, as written. */
  pending: string[];
  /** The local `$ref`s followed, as written; a lookup only, never iterated (P3). */
  references: Set<string>;
  /**
   * The declared models a spread request body names (`findSpreadBodyReference`): the body's fields
   * are the params, so it reaches no model of its own. A lookup only, never iterated (P3).
   */
  spreadNames: Set<string>;
}
