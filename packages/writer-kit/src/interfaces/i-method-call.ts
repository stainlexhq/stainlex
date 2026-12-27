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
  /**
   * Whether the last argument is a params object that sets no field, which a target leaves off when
   * its signature lets it; a positional argument that reads the same, such as an empty map, is not.
   */
  isParamsEmpty: boolean;
  /** The method the call invokes, so a caller can ask whether it is paginated or streamed. */
  method: IMethodModel;
}
