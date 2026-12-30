import type { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { INamingOverrideModel } from './i-naming-override-model.js';
import type { TypeReference } from './i-type-reference.js';

/**
 * A list whose elements all have one type.
 */
export interface IArrayTypeReference {
  /** The discriminant. */
  kind: TypeReferenceKind.array;
  /** The element type. */
  items: TypeReference;
  /** The fewest elements the list may hold, or `null` when the schema does not say (D41). */
  minItems: number | null;
  /** The most elements the list may hold, or `null` when the schema does not say (D41). */
  maxItems: number | null;
  /** Whether no two items may be the same (`uniqueItems: true`); absent when the schema does not say. */
  hasUniqueItems?: boolean;
  /** Whether `null` is also a valid value for the list itself. */
  isNullable: boolean;
  /**
   * The `x-stainless-naming` overrides of the schema it is typed from, in the order the spec writes
   * them (F7, F8; erratum 33-R1). Every target's entries are carried (D31); each writer acts on its
   * own, or refuses them. Empty for the root of a declared model's type, whose model carries them.
   */
  namingOverrides: readonly INamingOverrideModel[];
}
