import type { IEndpointBody } from './i-endpoint-body.js';

/**
 * One response of an endpoint, its `$ref` followed (M20 task 1573).
 */
export interface IEndpointResponse {
  /** Its description, as the spec writes it. */
  description: string | undefined;
  /** Its body, whose `key` is the status. */
  body: IEndpointBody;
}
