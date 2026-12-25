import type { IMethodModel } from '@stainlex/sdk-model';

/** An SDK method and the request it sends, for comparing hidden methods with exposed ones (F31, R49). */
export interface IMcpMethodRequest {
  /** The method. */
  method: IMethodModel;
  /** Its dotted config name, for example `accounts.cards.list`. */
  name: string;
  /** Its HTTP method and path, with every path parameter as `{}`, so two spellings of one path are equal. */
  request: string;
}
