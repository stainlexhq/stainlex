import type { IModelDefinition } from './i-model-definition.js';

/**
 * What `ModelWireUseService.recordSpecReach` finds in the bound operations: the declared models with
 * their spec reach recorded, and the models a spread request body names.
 */
export interface IModelSpecReach {
  /** The declared model definitions, in order, each `isReachedByMethod` when an operation names it. */
  definitions: IModelDefinition[];
  /**
   * The declared models a spread request body names (a nullable reference whose fields are the
   * params; F19). A lookup only, never iterated (P3): `dropSpreadOnlyModels` reads it.
   */
  spreadModelNames: ReadonlySet<string>;
}
