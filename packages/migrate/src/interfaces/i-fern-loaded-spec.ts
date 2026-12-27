import type { IInitEmitInput } from '@stainlex/bootstrap';
import type { IJsonObject } from '@stainlex/config';
import type { ISpecDocument } from '@stainlex/openapi';

/**
 * A Fern project's spec, loaded through its overrides and overlays (M19 task 1517).
 */
export interface IFernLoadedSpec {
  /** The spec with the transforms applied; the annotation engine reads its data and positions. */
  spec: ISpecDocument;
  /** The bootstrap's guess for it. */
  guess: IInitEmitInput;
  /** The `openapi.transforms` the overrides and overlays became, in the order Fern applies them. */
  transforms: readonly IJsonObject[];
}
