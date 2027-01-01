import type { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';

/**
 * A use of a declared model, by name.
 *
 * @remarks
 * A reference, never a copy, so every method that uses the schema shares one type (F7) and a
 * recursive model is a graph edge rather than an infinite expansion.
 */
export interface IModelTypeReference {
  /** The discriminant. */
  kind: TypeReferenceKind.model;
  /** The model's type name, as `IModelDefinition.name` spells it, for example `Account`. */
  name: string;
  /** Whether `null` is also a valid value. */
  isNullable: boolean;
  /**
   * `x-stainless-empty-object` on the schema that uses the model, a parameter or a property that
   * `$ref`s it: the use is of an object deliberately without properties. The reference keeps the
   * model's name and is written as the model (F19, M58).
   */
  isEmptyObject: boolean;
  /**
   * The model the spec names here, where a target names its params model instead (`param_model`,
   * `ModelRenameService.nameParamsModels`); absent otherwise.
   */
  specModelName?: string;
}
