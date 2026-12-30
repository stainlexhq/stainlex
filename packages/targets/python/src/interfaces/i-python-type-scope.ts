import type { ICasingModel, IModelDefinition } from '@stainlex/sdk-model';

import type { PythonTypeSide } from '../enums/python-type-side.enum.js';
import type { IPythonImport } from './i-python-import.js';

/**
 * What writing one type annotation depends on: the side it is written for and the declared models
 * a reference can name.
 */
export interface IPythonTypeScope {
  /** The side the annotation is written for. */
  side: PythonTypeSide;
  /** Every declared model the Python writer writes, by name, so a reference finds its module. */
  modelsByName: ReadonlyMap<string, IModelDefinition>;
  /** The SDK model's casing, whose initialisms name a referenced model's module. */
  casing: ICasingModel;
  /** What holds the type, such as `model Item`, named when the type cannot be written. */
  subject: string;
  /**
   * The params module, as a dotted path from the package root (`types.reranking_create_params`),
   * whose classes an inline object of a method argument is: the argument names the class through the
   * module (`reranking_create_params.ChunkingOptions`, `I resources/rerankings.py:10,56@12b6674`).
   * `null` where the classes are declared in the module being written.
   */
  nestedClassModule: string | null;
  /**
   * The classes and aliases the module being written declares for the inline objects it holds
   * (`PythonClassService.toModuleScope`), which a declared model of one of these names is imported
   * beside under another name. Absent where the module declares none.
   */
  nestedClassNames?: readonly string[];
  /**
   * The import of the whole `datetime` module that the model module being written names its dates and
   * date-times through, as one of its fields would hide the type of its own name
   * (`findDatetimeModuleImport`); `null` or absent where it names the types themselves.
   */
  datetimeModule?: IPythonImport | null;
  /**
   * Whether a params class and a method's keyword arguments sort each group of their fields by name
   * (`orderRequestFields`): `false` under `settings.sort_schema_properties: false`, which keeps spec
   * order (`I resources/rerankings.py:50-56@12b6674`). Read on the params and argument sides only;
   * a scope that writes neither (a response, a page, a webhook event) sets `true`, the default.
   */
  sortsRequestFields: boolean;
}
