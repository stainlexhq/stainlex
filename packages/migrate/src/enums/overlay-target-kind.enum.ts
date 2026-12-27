/**
 * What an Overlay `update` action's target selects in the spec, which decides the transform it
 * becomes (Overlay 1.0.0 §4.4.3.1: an object target is merged into, an array target is appended to).
 */
export enum OverlayTargetKind {
  /** Every selected node is an object: the action becomes `merge`. */
  object = 'object',
  /** Every selected node is an array: the action becomes `append`. */
  array = 'array',
  /** The target selects nothing, so the kind cannot be told. */
  none = 'none',
  /** The target selects a scalar, or objects and arrays together. */
  mixed = 'mixed',
}
