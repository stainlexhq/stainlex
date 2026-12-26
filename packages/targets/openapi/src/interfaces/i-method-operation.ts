import type { IMethodModel, JsonValue } from '@stainlex/sdk-model';

/** A method with the operation it calls, as one published file holds it. */
export interface IMethodOperation {
  /** The method. */
  method: IMethodModel;
  /** The operation; `undefined` when the file has none there. */
  operation: JsonValue | undefined;
}
