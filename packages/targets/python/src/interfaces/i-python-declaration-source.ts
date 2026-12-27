import type { ISdkModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import type { IPythonResourceLocation } from './i-python-resource-location.js';

/**
 * The Python source an SDK's methods and types are declared in, before formatting (F45, M20 task
 * 1570).
 */
export interface IPythonDeclarationSource {
  /** The model it is written from: Python's type names. */
  model: ISdkModel;
  /** The written resources, which say what module and class each method is in. */
  locations: readonly IPythonResourceLocation[];
  /** The resource modules, then the `types/` modules. */
  files: readonly IOutputFile[];
}
