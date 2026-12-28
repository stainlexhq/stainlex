import type { IGeneratedSource } from '../ports/generated-source.port.js';
import type { IDeclaredModelPath } from './i-declared-model-path.js';
import type { IGeneratedDeclaration } from './i-generated-declaration.js';
import type { ISdkJsonTypeDeclaration } from './i-sdk-json-type-declaration.js';

/**
 * What one run of `DeclarationTreeService` carries (F45, M20 task 1570).
 */
export interface IDeclarationWalk {
  /** The target's generated source. */
  source: IGeneratedSource;
  /** Where each declared model's form is declared. */
  modelPaths: ReadonlyMap<IGeneratedDeclaration, IDeclaredModelPath>;
  /** Every type, field and value declared so far, by path, in the order declared. */
  types: Map<string, ISdkJsonTypeDeclaration>;
  /** Each declaration typed by a model, with the path whose children it shares. */
  sharedChildren: Map<string, string>;
}
