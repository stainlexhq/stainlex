import type { ModelWireUse } from '@stainlex/sdk-model';

/**
 * The names one written form of a declaration takes in its Go package, with the side of the wire the
 * form sits on (F41, design 3 §10.2): a model's response struct with its nested types and enum
 * values, its params form, an enum with its constants, a method's params or response struct.
 */
export interface IGoDeclaredForm {
  /** The form's own name first, then the names of the types and constants nested in it. */
  names: readonly string[];
  /** The side of the wire the whole form sits on. */
  position: ModelWireUse;
}
