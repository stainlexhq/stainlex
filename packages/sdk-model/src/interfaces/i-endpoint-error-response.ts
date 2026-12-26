import type { IEndpointBody } from './i-endpoint-body.js';

/**
 * One error response of an endpoint, its `$ref` followed (M20 task 1573).
 */
export interface IEndpointErrorResponse {
  /** Its description, as the spec writes it. */
  description: string | undefined;
  /** Its body, whose `key` is the status. */
  body: IEndpointBody;
}
