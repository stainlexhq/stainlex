import type { IModelDefinition } from '@stainlex/sdk-model';

/**
 * A declared model with the path SDKJSON keys it by (F45, E-16).
 */
export interface ISdkJsonLocatedModel {
  /** The model. */
  definition: IModelDefinition;
  /** `(resource) <path> > (model) <name>`. */
  stainlessPath: string;
}
