import type { ILocatedResourceMethod } from '@stainlex/writer-kit';

/**
 * A documented method with the path SDKJSON keys it by (F45, E-16).
 */
export interface ISdkJsonLocatedMethod {
  /** The method and the resources that reach it. */
  located: ILocatedResourceMethod;
  /** `(resource) <path> > (method) <name>`. */
  stainlessPath: string;
}
