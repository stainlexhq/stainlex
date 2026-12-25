import type { IJsonObject } from '@stainlex/config';

/**
 * A Speakeasy `x-speakeasy-pagination` value, mapped to a Stainless pagination scheme (F13).
 */
export interface ISpeakeasyPaginationScheme {
  /** The scheme's name, derived from its shape so equal shapes share one scheme. */
  name: string;
  /** The `pagination[]` entry. */
  scheme: IJsonObject;
  /** What of the value the scheme does not carry, such as `its `limit` input`; empty when all is carried. */
  notCarried: readonly string[];
}
