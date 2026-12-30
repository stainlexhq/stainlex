import type { IOpenApiOperation } from './i-open-api-document.js';

/** One call of the document with where it stands. */
export interface IApiReferenceCall {
  /** Its method, in capitals. */
  method: string;
  /** Its path, with `{name}` for each part that varies. */
  path: string;
  /** The rest. */
  operation: IOpenApiOperation;
}
