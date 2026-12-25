import type { IMethodModel } from '@stainlex/sdk-model';

/**
 * A method call against the generated SDK, held in two parts so a caller can add an options
 * argument to it: a README section, or a snippet (F34, F36).
 */
export interface IMethodCall {
  /** What is called, for example `client.accounts.create`. */
  callee: string;
  /** The arguments, each as source text, in order. */
  args: readonly string[];
  /** The method the call invokes, so a caller can ask whether it is paginated or streamed. */
  method: IMethodModel;
}
