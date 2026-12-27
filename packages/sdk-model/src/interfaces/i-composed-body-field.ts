import type { IModelDefinition } from './i-model-definition.js';
import type { IPropertyModel } from './i-property-model.js';

/** A field a method's body takes from a declared model it composes, which no parameter lists. */
export interface IComposedBodyField {
  /** The field, as the model or the union variant declares it. */
  property: IPropertyModel;
  /** The model that declares it, or `null` for a field of an inline object, such as a union's variant. */
  model: IModelDefinition | null;
}
