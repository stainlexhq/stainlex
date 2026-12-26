import type { IMethodModel } from '@stainlex/sdk-model';

/** A documented method, which SDKJSON has snippets of. */
export interface ISampledMethod {
  /** Its name with its resources', such as `pets.list`: the same for the model and for SDKJSON. */
  methodPath: string;
  /** The method. */
  method: IMethodModel;
}
