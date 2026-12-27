import type { IOutputFile } from '@stainlex/writer-kit';

import type { IGoSdkContext } from './i-go-sdk-context.js';

/**
 * The Go source an SDK's methods and types are declared in (F45, M20 task 1570).
 */
export interface IGoDeclarationSource {
  /** What it is written from: the model as Go writes it, and the surface that names it. */
  context: IGoSdkContext;
  /** The resource files, then `shared/shared.go`. */
  files: readonly IOutputFile[];
}
