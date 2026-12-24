import type { ICasingModel, IModelDefinition } from '@stainlex/sdk-model';

/**
 * What writing a `types/` module reads from the SDK model: the written models, the casing, and
 * whether a params class sorts its fields (`IPythonTypeScope.sortsRequestFields`).
 */
export interface IPythonTypesContext {
  /** Every declared model the Python writer writes, by name, so a reference finds its module. */
  modelsByName: ReadonlyMap<string, IModelDefinition>;
  /** The SDK model's casing, which names the module and those it imports. */
  casing: ICasingModel;
  /**
   * Whether a params class sorts each group of its fields by name (`sortsSchemaProperties`); a
   * module with no params class does not read it.
   */
  sortsRequestFields: boolean;
}
