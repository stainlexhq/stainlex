import type { ISdkModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import type { IResourceLocation } from './i-resource-location.js';

/**
 * The TypeScript source an SDK's methods and types are declared in, before formatting (F45, M20 task
 * 1570).
 */
export interface ITypeScriptDeclarationSource {
  /** The model it is written from: TypeScript's type names, without the members it leaves out. */
  model: ISdkModel;
  /** The written resources, which say what file and class each method is in. */
  locations: readonly IResourceLocation[];
  /** The client class, the resource files, the model-only files, `top-level.ts` and the page classes'
   * file, whose params types a list method's extends. */
  files: readonly IOutputFile[];
}
