import type { IJsonObject } from '@stainlex/config';
import type { ISpecDocument } from '@stainlex/openapi';

/**
 * A Speakeasy target's spec, loaded with its overlays' transforms applied.
 */
export interface ISpeakeasyLoadedSpec {
  /** The spec after the transforms. */
  spec: ISpecDocument;
  /** The `openapi.transforms` entries the overlays gave; empty when there are none. */
  transforms: readonly IJsonObject[];
}
