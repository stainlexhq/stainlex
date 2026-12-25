import type { IMethodModel } from '@stainlex/sdk-model';

/** An SDK method and the request it sends, for comparing hidden methods with exposed ones (F31, R49). */
export interface IMcpMethodRequest {
  /** The method. */
  method: IMethodModel;
  /** Its dotted config name, for example `accounts.cards.list`. */
  name: string;
  /**
   * Its HTTP method and decoded path, every path parameter alike, so two spellings of one request are equal; `null` when
   * the MCP server refuses every request to the path.
   */
  request: string | null;
}
