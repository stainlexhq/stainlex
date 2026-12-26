import type { JsonValue } from '@stainlex/config';
import type { IDeprecationModel, TypeReference } from '@stainlex/sdk-model';

/**
 * What the SDK model says of a field or a model that its generated source does not: the part
 * `IPropertyModel`, `IParameterModel` and `IModelDefinition` share (F45, M20 task 1570).
 */
export interface IDocumentedField {
  /** The name on the wire. */
  wireName: string;
  /** The JSON pointer of its schema or parameter, or `null` for an alias model, which has none. */
  specPointer: string | null;
  /** Its type, for its nullability and constraints, or `null` for an object model. */
  type: TypeReference | null;
  /** Its description, or `null`. */
  description: string | null;
  /** Its default, or `null`; absent for a model, which has none. */
  defaultValue?: JsonValue | null;
  /** Its deprecation, or `null`. */
  deprecation: IDeprecationModel | null;
}
