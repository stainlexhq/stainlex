import type { IJsonObject } from '@stainlex/config';

/**
 * The parts of a pagination scheme taken from a Speakeasy value's inputs and outputs.
 */
export interface ISpeakeasyPaginationParts {
  /** The Stainless `pagination[].type`. */
  schemeType: string;
  /** The `request` map. */
  request: IJsonObject;
  /** The `response` map, without the items field. */
  response: IJsonObject;
  /** Whether the page param is sent in the request body, so `param_location` is `body`. */
  isBody: boolean;
}
